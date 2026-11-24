package main

import (
	"bytes"
	"compress/gzip"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

var testSecret = []byte("0123456789abcdef0123456789abcdef")

func TestSessionCookie(t *testing.T) {
	now := time.Now()
	v := signSession(testSecret, now.Add(time.Hour))
	if !verifySession(testSecret, v, now) {
		t.Fatal("valid cookie rejected")
	}
	if verifySession(testSecret, v, now.Add(2*time.Hour)) {
		t.Fatal("expired cookie accepted")
	}
	if verifySession([]byte("another-secret-another-secret-xx"), v, now) {
		t.Fatal("cookie verified with wrong secret")
	}
	exp, sig, _ := strings.Cut(v, ".")
	if verifySession(testSecret, exp+"9."+sig, now) {
		t.Fatal("tampered expiry accepted")
	}
	for _, bad := range []string{"", ".", "abc", "123.!!!", exp + "."} {
		if verifySession(testSecret, bad, now) {
			t.Fatalf("garbage %q accepted", bad)
		}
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
	s, err := OpenStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	a, err := newApp(Config{Username: testUser, Password: "pw-very-private", Secret: testSecret, TOTPKey: testTOTP, CookieSecure: true}, s)
	if err != nil {
		t.Fatal(err)
	}
	return a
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
