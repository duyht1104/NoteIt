package main

import (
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
	cookieName   = "kn_session"
	sessionTTL   = 30 * 24 * time.Hour
	maxFails     = 5
	failWindow   = 10 * time.Minute
	lockDuration = 10 * time.Minute
)

// signSession returns "<expiry unix>.<base64url HMAC-SHA256(expiry)>".
func signSession(secret []byte, exp time.Time) string {
	v := strconv.FormatInt(exp.Unix(), 10)
	return v + "." + base64.RawURLEncoding.EncodeToString(mac(secret, v))
}

func verifySession(secret []byte, value string, now time.Time) bool {
	v, sig, ok := strings.Cut(value, ".")
	if !ok {
		return false
	}
	got, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil || !hmac.Equal(got, mac(secret, v)) {
		return false
	}
	exp, err := strconv.ParseInt(v, 10, 64)
	return err == nil && now.Unix() < exp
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

func (a *App) authed(r *http.Request) bool {
	c, err := r.Cookie(cookieName)
	return err == nil && verifySession(a.cfg.Secret, c.Value, time.Now())
}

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
	case "/login", "/logout", "/healthz":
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
		if isPublic(r) || a.authed(r) {
			next.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		http.Redirect(w, r, "/login", http.StatusSeeOther)
	})
}

func (a *App) loginPage(w http.ResponseWriter, r *http.Request) {
	if a.authed(r) {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	a.renderLogin(w, http.StatusOK, "")
}

// renderLogin never echoes anything the user typed back into the page.
func (a *App) renderLogin(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	strings.NewReplacer("{{V}}", a.hash, "{{ERR}}", html.EscapeString(msg)).WriteString(w, a.loginHTML)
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
func (a *App) useTOTP(step uint64) bool {
	a.totpMu.Lock()
	defer a.totpMu.Unlock()
	if step <= a.totpLast {
		return false
	}
	a.totpLast = step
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
		a.renderLogin(w, http.StatusTooManyRequests, "Too many attempts. Try again in 10 minutes.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	user, pass := r.PostFormValue("username"), r.PostFormValue("password")
	okUser := equalSecret(strings.ToLower(strings.TrimSpace(user)), strings.ToLower(a.cfg.Username))
	okPass := equalSecret(pass, a.cfg.Password)
	step, okCode := checkTOTP(a.cfg.TOTPKey, r.PostFormValue("code"), time.Now())
	if !okUser || !okPass || !okCode || !a.useTOTP(step) {
		a.limiter.Fail(ip)
		logf("login failed ip=%s", ip)
		a.renderLogin(w, http.StatusUnauthorized, "Incorrect username, password or code.")
		return
	}
	a.limiter.Reset(ip)
	a.setCookie(w, signSession(a.cfg.Secret, time.Now().Add(sessionTTL)), int(sessionTTL/time.Second))
	logf("login ok ip=%s", ip)
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	a.setCookie(w, "", -1)
	http.Redirect(w, r, "/login", http.StatusSeeOther)
}
