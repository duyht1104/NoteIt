package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"html"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	cookieName = "kn_session"
	// 400 days is the longest cookie lifetime Chromium browsers (Chrome, Edge, Brave) accept.
	// The cookie is renewed on every visit once it's a day old, so an account in use never expires.
	sessionTTL    = 400 * 24 * time.Hour
	renewAfter    = 24 * time.Hour
	oldSessionTTL = 30 * 24 * time.Hour // lifetime of cookies issued before renewal existed
	maxFails      = 5
	failWindow    = 10 * time.Minute
	lockDuration  = 10 * time.Minute
)

// signSession returns "s2.<user id>.<issued unix>.<base64url HMAC-SHA256 of the rest>".
func signSession(secret []byte, uid string, issued time.Time) string {
	v := "s2." + uid + "." + strconv.FormatInt(issued.Unix(), 10)
	return v + "." + base64.RawURLEncoding.EncodeToString(mac(secret, v))
}

// verifySession returns the user id and issue time (unix) of a valid, unexpired session.
// It also accepts the older "<user id>.<expiry>.<sig>" cookies, so nobody is signed out by the upgrade.
func verifySession(secret []byte, value string, now time.Time) (string, int64, bool) {
	i := strings.LastIndexByte(value, '.')
	if i < 0 {
		return "", 0, false
	}
	v, sig := value[:i], value[i+1:]
	got, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil || !hmac.Equal(got, mac(secret, v)) {
		return "", 0, false
	}
	parts := strings.Split(v, ".")
	var uid string
	var issued, exp int64
	switch {
	case len(parts) == 3 && parts[0] == "s2":
		uid = parts[1]
		issued, err = strconv.ParseInt(parts[2], 10, 64)
		exp = issued + int64(sessionTTL/time.Second)
	case len(parts) == 2:
		uid = parts[0]
		exp, err = strconv.ParseInt(parts[1], 10, 64)
		issued = exp - int64(oldSessionTTL/time.Second)
	default:
		return "", 0, false
	}
	if uid == "" || err != nil || now.Unix() >= exp || issued > now.Unix()+300 {
		return "", 0, false
	}
	return uid, issued, true
}

func mac(secret []byte, v string) []byte {
	m := hmac.New(sha256.New, secret)
	m.Write([]byte(v))
	return m.Sum(nil)
}

// equalSecret compares in constant time; hashing first hides length differences.
func equalSecret(a, b string) bool {
	ha, hb := sha256.Sum256([]byte(a)), sha256.Sum256([]byte(b))
	return subtle.ConstantTimeCompare(ha[:], hb[:]) == 1
}

// limiter locks an IP out for lockDuration after maxFails failures within failWindow.
type limiter struct {
	mu  sync.Mutex
	m   map[string]*attempts
	now func() time.Time
}

type attempts struct {
	fails []time.Time
	until time.Time
}

func newLimiter() *limiter { return &limiter{m: map[string]*attempts{}, now: time.Now} }

func (l *limiter) Allowed(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	a := l.m[ip]
	return a == nil || !l.now().Before(a.until)
}

func (l *limiter) Fail(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if len(l.m) > 10000 { // drop stale entries so the map can't grow forever
		for k, a := range l.m {
			if now.After(a.until) && (len(a.fails) == 0 || now.Sub(a.fails[len(a.fails)-1]) > failWindow) {
				delete(l.m, k)
			}
		}
	}
	a := l.m[ip]
	if a == nil {
		a = &attempts{}
		l.m[ip] = a
	}
	recent := a.fails[:0]
	for _, t := range a.fails {
		if now.Sub(t) < failWindow {
			recent = append(recent, t)
		}
	}
	a.fails = append(recent, now)
	if len(a.fails) >= maxFails {
		a.until = now.Add(lockDuration)
		a.fails = nil
	}
}

func (l *limiter) Reset(ip string) {
	l.mu.Lock()
	delete(l.m, ip)
	l.mu.Unlock()
}

// clientIP trusts CF-Connecting-IP: the origin is only reachable through the tunnel.
func clientIP(r *http.Request) string {
	if ip := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); ip != "" {
		return ip
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// authed returns the signed-in user, or nil.
func (a *App) authed(r *http.Request) *User {
	u, _, _ := a.session(r)
	return u
}

// session returns the signed-in user, when the session was issued, and (when there is no
// user) a short reason for the server log.
func (a *App) session(r *http.Request) (*User, int64, string) {
	c, err := r.Cookie(cookieName)
	if err != nil {
		return nil, 0, "no cookie"
	}
	uid, issued, ok := verifySession(a.cfg.Secret, c.Value, time.Now())
	if !ok {
		return nil, 0, "invalid or expired cookie"
	}
	for _, u := range a.users {
		if u.ID == uid {
			// a password change signs out every session issued before it
			if issued < u.changedAt() {
				return nil, 0, "signed out by a password change"
			}
			return u, issued, ""
		}
	}
	return nil, 0, "unknown account"
}

type ctxKey struct{}

// userOf is the signed-in user of an authenticated request.
func userOf(r *http.Request) *User { u, _ := r.Context().Value(ctxKey{}).(*User); return u }

func (a *App) setCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: cookieName, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: a.cfg.CookieSecure, SameSite: http.SameSiteLaxMode,
	})
}

// isPublic lists everything reachable without a session.
func isPublic(r *http.Request) bool {
	p := r.URL.Path
	switch p {
	case "/login", "/login/password", "/logout", "/healthz":
		return true
	}
	if strings.HasPrefix(p, "/static/") {
		switch p[strings.LastIndexByte(p, '/')+1:] {
		case "app.css", "icon.svg", "theme.js":
			return strings.Count(p, "/") == 3 // /static/{v}/file only
		}
	}
	return false
}

func (a *App) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, issued, why := a.session(r)
		if u != nil {
			// sliding session: re-issue the cookie once a day, so it never runs out while in use
			if time.Since(time.Unix(issued, 0)) > renewAfter && r.URL.Path != "/logout" {
				a.signIn(w, u)
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
			return
		}
		if isPublic(r) {
			next.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == "/" {
			logf("auth: sent to login (%s) ip=%s ua=%q", why, clientIP(r), clip(r.UserAgent(), 120))
			// just signed in (?signedin) but the cookie didn't come back: the browser is blocking it
			if why == "no cookie" && r.URL.Query().Has("signedin") {
				http.Redirect(w, r, "/login?cookies=blocked", http.StatusSeeOther)
				return
			}
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		http.Redirect(w, r, "/login", http.StatusSeeOther)
	})
}

func (a *App) loginPage(w http.ResponseWriter, r *http.Request) {
	if a.authed(r) != nil {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	mode, msg := "signin", ""
	if r.URL.Query().Has("change") {
		mode = "change"
	}
	if r.URL.Query().Get("cookies") == "blocked" {
		msg = "Signed in, but this browser blocked the sign-in cookie. Allow cookies for this site (not \"block all cookies\", not a private/Focus tab) and try again."
	}
	a.renderLogin(w, http.StatusOK, mode, msg)
}

// renderLogin shows the sign-in or change-password form. It never echoes anything the user typed.
func (a *App) renderLogin(w http.ResponseWriter, status int, mode, msg string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	errSignin, errChange, afSignin, afChange := msg, "", "autofocus", ""
	if mode == "change" {
		errSignin, errChange, afSignin, afChange = "", msg, "", "autofocus"
	}
	strings.NewReplacer("{{V}}", a.hash, "{{MODE}}", mode, "{{ERR}}", html.EscapeString(errSignin), "{{ERR_CHANGE}}", html.EscapeString(errChange),
		"{{AF_SIGNIN}}", afSignin, "{{AF_CHANGE}}", afChange).WriteString(w, a.loginHTML)
}

// verifyCredentials checks username + password + one-time code. Every account is compared so
// timing doesn't reveal which usernames exist; a used code can't be used again.
func (a *App) verifyCredentials(name, pass, code string) (*User, bool) {
	name = strings.ToLower(strings.TrimSpace(name))
	var u *User
	for _, c := range a.users {
		if equalSecret(name, strings.ToLower(c.Name)) {
			u = c
		}
	}
	if u == nil {
		checkHash(pass, dummyHash)
		return nil, false
	}
	okPass := u.checkPassword(pass)
	step, okCode := checkTOTP(u.TOTPKey, code, time.Now())
	return u, okPass && okCode && u.useTOTP(step)
}

// totpCode is RFC 6238 TOTP (HMAC-SHA1, 6 digits) for one 30-second step.
func totpCode(key []byte, step uint64) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], step)
	m := hmac.New(sha1.New, key)
	m.Write(msg[:])
	h := m.Sum(nil)
	o := h[len(h)-1] & 0x0f
	return fmt.Sprintf("%06d", (binary.BigEndian.Uint32(h[o:o+4])&0x7fffffff)%1000000)
}

// checkTOTP accepts the current step ±1 (clock drift) and returns the matched step.
func checkTOTP(key []byte, code string, now time.Time) (uint64, bool) {
	code = strings.ReplaceAll(strings.TrimSpace(code), " ", "")
	if len(key) == 0 || len(code) != 6 {
		return 0, false
	}
	cur := now.Unix() / 30
	for _, d := range []int64{0, -1, 1} {
		step := uint64(cur + d)
		if subtle.ConstantTimeCompare([]byte(totpCode(key, step)), []byte(code)) == 1 {
			return step, true
		}
	}
	return 0, false
}

// useTOTP rejects a code whose step was already used, so a seen code can't be replayed.
func (u *User) useTOTP(step uint64) bool {
	u.totpMu.Lock()
	defer u.totpMu.Unlock()
	if step <= u.totpLast {
		return false
	}
	u.totpLast = step
	return true
}

// parseTOTPSecret decodes a base32 secret as shown by authenticator apps (spaces, padding and case ignored).
func parseTOTPSecret(s string) ([]byte, error) {
	s = strings.ToUpper(strings.TrimRight(strings.ReplaceAll(s, " ", ""), "="))
	return base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(s)
}

func (a *App) login(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	if !a.limiter.Allowed(ip) {
		logf("login locked ip=%s", ip)
		a.renderLogin(w, http.StatusTooManyRequests, "signin", "Too many attempts. Try again in 10 minutes.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	u, ok := a.verifyCredentials(r.PostFormValue("username"), r.PostFormValue("password"), r.PostFormValue("code"))
	if !ok {
		a.limiter.Fail(ip)
		logf("login failed ip=%s", ip)
		a.renderLogin(w, http.StatusUnauthorized, "signin", "Incorrect username, password or code.")
		return
	}
	a.limiter.Reset(ip)
	a.signIn(w, u)
	logf("login ok user=%s ip=%s", u.ID, ip)
	http.Redirect(w, r, "/?signedin", http.StatusSeeOther)
}

func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	a.setCookie(w, "", -1)
	http.Redirect(w, r, "/login", http.StatusSeeOther)
}
