package main

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

var testSecret = []byte("0123456789abcdef0123456789abcdef")

func TestSessionCookie(t *testing.T) {
	now := time.Now()
	ok := func(v string, at time.Time) bool { _, _, ok := verifySession(testSecret, v, at); return ok }
	v := signSession(testSecret, "2", now)
	if uid, iat, good := verifySession(testSecret, v, now); !good || uid != "2" || iat != now.Unix() {
		t.Fatalf("valid cookie rejected: %q %v", uid, good)
	}
	if !ok(v, now.Add(sessionTTL-time.Minute)) {
		t.Fatal("cookie should last the full session lifetime")
	}
	if ok(v, now.Add(sessionTTL+time.Second)) {
		t.Fatal("expired cookie accepted")
	}
	if ok(signSession(testSecret, "2", now.Add(time.Hour)), now) {
		t.Fatal("cookie issued in the future accepted")
	}
	if _, _, good := verifySession([]byte("another-secret-another-secret-xx"), v, now); good {
		t.Fatal("cookie verified with wrong secret")
	}
	i := strings.LastIndexByte(v, '.')
	if ok(strings.Replace(v, "s2.2.", "s2.1.", 1), now) {
		t.Fatal("switching the user id must break the signature")
	}
	if ok(v[:i]+"9"+v[i:], now) {
		t.Fatal("tampered issue time accepted")
	}
	// cookies from before the upgrade ("<uid>.<expiry>.<sig>") keep working until they expire
	oldV := "1." + strconv.FormatInt(now.Add(10*24*time.Hour).Unix(), 10)
	old := oldV + "." + base64.RawURLEncoding.EncodeToString(mac(testSecret, oldV))
	if uid, _, good := verifySession(testSecret, old, now); !good || uid != "1" {
		t.Fatal("pre-upgrade cookie rejected")
	}
	if ok(old, now.Add(11*24*time.Hour)) {
		t.Fatal("pre-upgrade cookie accepted after its expiry")
	}
	for _, bad := range []string{"", ".", "abc", "123.!!!", v[:i] + ".", "." + v[2:], "s2..1." + v[i+1:]} {
		if ok(bad, now) {
			t.Fatalf("garbage %q accepted", bad)
		}
	}
}

// A session older than a day gets a fresh cookie on the next request; a fresh one doesn't.
func TestSessionRenewal(t *testing.T) {
	a := testApp(t)
	h := a.Handler()
	get := func(issued time.Time) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "/api/state", nil)
		r.AddCookie(&http.Cookie{Name: cookieName, Value: signSession(testSecret, "1", issued)})
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	if w := get(time.Now().Add(-time.Hour)); w.Code != 200 || len(w.Result().Cookies()) != 0 {
		t.Fatalf("fresh session: %d, cookies %d", w.Code, len(w.Result().Cookies()))
	}
	w := get(time.Now().Add(-300 * 24 * time.Hour))
	cs := w.Result().Cookies()
	if w.Code != 200 || len(cs) != 1 || cs[0].MaxAge != int(sessionTTL/time.Second) || !cs[0].HttpOnly || !cs[0].Secure {
		t.Fatalf("old session not renewed: %d %+v", w.Code, cs)
	}
	if _, iat, ok := verifySession(testSecret, cs[0].Value, time.Now()); !ok || time.Since(time.Unix(iat, 0)) > time.Minute {
		t.Fatal("renewed cookie isn't fresh")
	}
	if w := get(time.Now().Add(-401 * 24 * time.Hour)); w.Code != 401 {
		t.Fatalf("expired session: %d", w.Code)
	}
}

// A browser that refuses the cookie lands on the login page with an explanation, not a silent loop.
func TestCookieBlockedMessage(t *testing.T) {
	h := testApp(t).Handler()
	w := postLogin(h, testUser, "pw-very-private", nowCode())
	if w.Header().Get("Location") != "/?signedin" {
		t.Fatalf("login redirect: %q", w.Header().Get("Location"))
	}
	r := httptest.NewRequest("GET", "/?signedin", nil) // no cookie sent back
	rw := httptest.NewRecorder()
	h.ServeHTTP(rw, r)
	if rw.Header().Get("Location") != "/login?cookies=blocked" {
		t.Fatalf("cookie-less return: %d %q", rw.Code, rw.Header().Get("Location"))
	}
	rw = httptest.NewRecorder()
	h.ServeHTTP(rw, httptest.NewRequest("GET", "/login?cookies=blocked", nil))
	if !strings.Contains(rw.Body.String(), "blocked the sign-in cookie") {
		t.Fatal("no explanation shown")
	}
	rw = httptest.NewRecorder() // plain visit without a cookie: normal login page, no message
	h.ServeHTTP(rw, httptest.NewRequest("GET", "/", nil))
	if rw.Header().Get("Location") != "/login" {
		t.Fatalf("plain visit: %q", rw.Header().Get("Location"))
	}
}

func TestLimiter(t *testing.T) {
	l := newLimiter()
	now := time.Now()
	l.now = func() time.Time { return now }
	for i := 0; i < maxFails; i++ {
		if !l.Allowed("1.2.3.4") {
			t.Fatalf("blocked after %d failures", i)
		}
		l.Fail("1.2.3.4")
	}
	if l.Allowed("1.2.3.4") {
		t.Fatal("not blocked after 5 failures")
	}
	if !l.Allowed("5.6.7.8") {
		t.Fatal("other IP blocked")
	}
	now = now.Add(lockDuration + time.Second)
	if !l.Allowed("1.2.3.4") {
		t.Fatal("still blocked after lockout")
	}
	// failures spread beyond the window don't add up
	for i := 0; i < 10; i++ {
		l.Fail("9.9.9.9")
		now = now.Add(failWindow / 4)
	}
	if !l.Allowed("9.9.9.9") {
		t.Fatal("slow failures should not lock out")
	}
}

var testTOTP = []byte("12345678901234567890")

func TestTOTP(t *testing.T) {
	// RFC 6238 appendix B (SHA1), last 6 digits
	for ts, want := range map[int64]string{59: "287082", 1111111109: "081804", 1234567890: "005924", 2000000000: "279037"} {
		if got := totpCode(testTOTP, uint64(ts/30)); got != want {
			t.Fatalf("t=%d: got %s want %s", ts, got, want)
		}
	}
	now := time.Unix(1111111109, 0)
	for _, c := range []string{"081804", " 081 804 "} {
		if _, ok := checkTOTP(testTOTP, c, now); !ok {
			t.Fatalf("%q rejected", c)
		}
	}
	if _, ok := checkTOTP(testTOTP, "081804", now.Add(30*time.Second)); !ok {
		t.Fatal("one step of drift should be accepted")
	}
	if _, ok := checkTOTP(testTOTP, "081804", now.Add(60*time.Second)); ok {
		t.Fatal("two steps of drift accepted")
	}
	if _, ok := checkTOTP(testTOTP, "081804", now.Add(5*time.Minute)); ok {
		t.Fatal("stale code accepted")
	}
	if _, ok := checkTOTP(nil, "081804", now); ok {
		t.Fatal("empty key accepted")
	}
	k, err := parseTOTPSecret("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")
	if err != nil || string(k) != string(testTOTP) {
		t.Fatalf("parse: %q %v", k, err)
	}
}

const testUser = "Someone@Example.com"

func testApp(t *testing.T) *App {
	t.Helper()
	a, err := newApp(Config{
		Users: []UserConfig{
			{Name: testUser, Password: "pw-very-private", TOTPKey: testTOTP},
			{Name: "second@example.org", Password: "pw-second-user", TOTPKey: testTOTP2},
		},
		Secret: testSecret, DataDir: t.TempDir(), CookieSecure: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for _, u := range a.users {
			u.events.Close()
		}
	})
	return a
}

var testTOTP2 = []byte("abcdefghijklmnopqrst")

func TestLoadConfigAccounts(t *testing.T) {
	// start clean: a shell running the app locally may have extra accounts set
	for i := 2; i <= 9; i++ {
		for _, k := range []string{"APP_USERNAME_", "APP_PASSWORD_", "APP_TOTP_SECRET_"} {
			t.Setenv(k+strconv.Itoa(i), "")
		}
	}
	t.Setenv("APP_SECRET", string(testSecret))
	t.Setenv("APP_USERNAME", "a@x.com")
	t.Setenv("APP_PASSWORD", "pa")
	t.Setenv("APP_TOTP_SECRET", "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")
	c, err := loadConfig()
	if err != nil || len(c.Users) != 1 {
		t.Fatalf("one account: %v %d", err, len(c.Users))
	}
	t.Setenv("APP_USERNAME_2", "b@x.com")
	if _, err := loadConfig(); err == nil || !strings.Contains(err.Error(), "APP_PASSWORD_2") {
		t.Fatalf("half-configured account 2 should name what's missing: %v", err)
	}
	t.Setenv("APP_PASSWORD_2", "pb")
	t.Setenv("APP_TOTP_SECRET_2", "MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U")
	if c, err = loadConfig(); err != nil || len(c.Users) != 2 || c.Users[1].Name != "b@x.com" {
		t.Fatalf("two accounts: %v %+v", err, c.Users)
	}
	t.Setenv("APP_USERNAME_2", "A@X.com")
	if _, err := loadConfig(); err == nil {
		t.Fatal("duplicate username accepted")
	}
}

// Two accounts must never see each other's notes, and live updates must not cross over.
func TestAccountsAreIsolated(t *testing.T) {
	a := testApp(t)
	srv := httptest.NewServer(a.Handler())
	defer srv.Close()
	c1 := postLogin(a.Handler(), testUser, "pw-very-private", nowCode()).Result().Cookies()[0]
	w2 := postLogin(a.Handler(), "second@example.org", "pw-second-user", totpCode(testTOTP2, uint64(time.Now().Unix()/30)))
	if w2.Code != http.StatusSeeOther {
		t.Fatalf("second account login: %d", w2.Code)
	}
	c2 := w2.Result().Cookies()[0]
	if w := postLogin(a.Handler(), "second@example.org", "pw-very-private", nowCode()); w.Code != 401 {
		t.Fatal("account 1's password + code must not open account 2")
	}

	// account 2 listens; account 1 creates a note
	req, _ := http.NewRequest("GET", srv.URL+"/api/events", nil)
	req.AddCookie(c2)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	got := make(chan string, 10)
	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := res.Body.Read(buf)
			if n > 0 {
				got <- string(buf[:n])
			}
			if err != nil {
				return
			}
		}
	}()
	<-got // hello
	cr, _ := http.NewRequest("POST", srv.URL+"/api/notes", strings.NewReader(`{"title":"private-1.md","content":"secret of account 1"}`))
	cr.AddCookie(c1)
	if r, err := http.DefaultClient.Do(cr); err != nil || r.StatusCode != 200 {
		t.Fatalf("create: %v", err)
	}
	select {
	case s := <-got:
		if strings.Contains(s, "private-1") {
			t.Fatal("account 2 received account 1's live update")
		}
	case <-time.After(300 * time.Millisecond):
	}
	state := func(c *http.Cookie) string {
		r := httptest.NewRequest("GET", "/api/state", nil)
		r.AddCookie(c)
		w := httptest.NewRecorder()
		a.Handler().ServeHTTP(w, r)
		return w.Body.String()
	}
	if s := state(c2); strings.Contains(s, "private-1") {
		t.Fatal("account 2 can read account 1's notes")
	}
	if s := state(c1); !strings.Contains(s, "private-1") {
		t.Fatal("account 1 lost its note")
	}
}

func nowCode() string { return totpCode(testTOTP, uint64(time.Now().Unix()/30)) }

func postLogin(h http.Handler, user, pass string, code ...string) *httptest.ResponseRecorder {
	form := url.Values{"username": {user}, "password": {pass}}
	if len(code) > 0 {
		form.Set("code", code[0])
	}
	r := httptest.NewRequest("POST", "/login", strings.NewReader(form.Encode()))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Header.Set("CF-Connecting-IP", "203.0.113.7")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestHTTPAuth(t *testing.T) {
	a := testApp(t)
	h := a.Handler()
	get := func(path string, cookie *http.Cookie) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}

	if w := get("/api/state", nil); w.Code != 401 || !strings.Contains(w.Header().Get("Content-Type"), "json") {
		t.Fatalf("api without cookie: %d %s", w.Code, w.Header().Get("Content-Type"))
	}
	if w := get("/", nil); w.Code != http.StatusSeeOther || w.Header().Get("Location") != "/login" {
		t.Fatalf("/ without cookie: %d", w.Code)
	}
	if w := get("/static/x/app.js", nil); w.Code != http.StatusSeeOther {
		t.Fatalf("app.js should need auth: %d", w.Code)
	}
	for _, p := range []string{"/healthz", "/login", "/static/x/app.css", "/static/x/icon.svg"} {
		if w := get(p, nil); w.Code != 200 {
			t.Fatalf("%s should be public: %d", p, w.Code)
		}
	}
	if w := get("/healthz", nil); w.Header().Get("Content-Security-Policy") == "" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal("security headers missing")
	}

	if w := postLogin(h, testUser, "pw-very-private"); w.Code != 401 {
		t.Fatalf("login without code: %d", w.Code)
	}
	code := nowCode()
	w := postLogin(h, " someone@example.com", "pw-very-private", code) // email is case-insensitive
	if w.Code != http.StatusSeeOther {
		t.Fatalf("good login: %d", w.Code)
	}
	if w := postLogin(h, testUser, "pw-very-private", code); w.Code != 401 {
		t.Fatalf("replayed code accepted: %d", w.Code)
	}
	c := w.Result().Cookies()[0]
	if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode || c.Path != "/" {
		t.Fatalf("cookie flags: %+v", c)
	}
	if w := get("/api/state", c); w.Code != 200 || !strings.Contains(w.Body.String(), "Welcome.md") {
		t.Fatalf("api with cookie: %d", w.Code)
	}
	if w := get("/", c); w.Code != 200 || !strings.Contains(w.Body.String(), "/static/"+a.hash+"/app.js") {
		t.Fatalf("index: %d", w.Code)
	}
}

// Credentials must never reach the browser: not in pages, assets, API responses or error pages.
func TestNoCredentialsInFrontend(t *testing.T) {
	a := testApp(t)
	h := a.Handler()
	w := postLogin(h, testUser, "pw-very-private", nowCode())
	c := w.Result().Cookies()[0]
	bad := []string{"someone", "example.com", "pw-very-private", "GEZDGNBV", "1234567890"}
	check := func(name, body string) {
		for _, s := range bad {
			if strings.Contains(strings.ToLower(body), strings.ToLower(s)) {
				t.Fatalf("%s leaks %q", name, s)
			}
		}
	}
	check("failed login page", postLogin(h, testUser, "wrong", "000000").Body.String())
	for _, p := range []string{"/", "/login", "/api/state", "/static/x/app.js", "/static/x/app.css", "/static/x/theme.js"} {
		r := httptest.NewRequest("GET", p, nil)
		r.AddCookie(c)
		rw := httptest.NewRecorder()
		h.ServeHTTP(rw, r)
		check(p, rw.Body.String())
	}
}

func TestGzipAssets(t *testing.T) {
	a := testApp(t)
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	zw.Write([]byte("console.log(1)"))
	zw.Close()
	a.web = fstest.MapFS{"vendor/x.js.gz": {Data: buf.Bytes()}, "app.css": {Data: []byte("body{}")}}
	h := a.static()
	get := func(p, enc string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "/static/v1/"+p, nil)
		r.SetPathValue("v", "v1")
		if enc != "" {
			r.Header.Set("Accept-Encoding", enc)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	if w := get("vendor/x.js", "gzip, br"); w.Header().Get("Content-Encoding") != "gzip" || !bytes.Equal(w.Body.Bytes(), buf.Bytes()) || !strings.Contains(w.Header().Get("Content-Type"), "javascript") {
		t.Fatalf("gzip passthrough: %d %v", w.Code, w.Header())
	}
	if w := get("vendor/x.js", ""); w.Header().Get("Content-Encoding") != "" || w.Body.String() != "console.log(1)" {
		t.Fatalf("no-gzip client got %q", w.Body.String())
	}
	if w := get("app.css", "gzip"); w.Body.String() != "body{}" {
		t.Fatalf("plain file: %q", w.Body.String())
	}
	if w := get("vendor/missing.js", "gzip"); w.Code != 404 {
		t.Fatalf("missing: %d", w.Code)
	}
}

func TestLoginRateLimit(t *testing.T) {
	h := testApp(t).Handler()
	for i := 1; i <= 5; i++ {
		if w := postLogin(h, testUser, "pw-very-private", "000000"); w.Code != 401 || !strings.Contains(w.Body.String(), "Incorrect") {
			t.Fatalf("attempt %d: %d", i, w.Code)
		}
	}
	if w := postLogin(h, testUser, "wrong"); w.Code != 429 {
		t.Fatalf("6th attempt: want 429, got %d", w.Code)
	}
	if w := postLogin(h, testUser, "pw-very-private", nowCode()); w.Code != 429 {
		t.Fatalf("locked IP must stay locked even with the right password: %d", w.Code)
	}
}
