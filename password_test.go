package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPasswordHash(t *testing.T) {
	h, err := hashPassword("correct horse battery")
	if err != nil || !strings.HasPrefix(h, "pbkdf2-sha256$600000$") {
		t.Fatalf("hash: %q %v", h, err)
	}
	if !checkHash("correct horse battery", h) || checkHash("correct horse batterY", h) {
		t.Fatal("hash check wrong")
	}
	h2, _ := hashPassword("correct horse battery")
	if h == h2 {
		t.Fatal("salt not random")
	}
	for _, bad := range []string{"", "x$1$a$b", "pbkdf2-sha256$0$AA$AA", "pbkdf2-sha256$600000$!!$AA"} {
		if checkHash("x", bad) {
			t.Fatalf("garbage hash %q accepted", bad)
		}
	}
	for cur, c := range map[string][3]string{
		"mismatch": {"old-password-1", "new-password-12", "new-password-13"},
		"short":    {"old-password-1", "short", "short"},
		"same":     {"old-password-1", "old-password-1", "old-password-1"},
		"spaces":   {"old-password-1", " new-password-12", " new-password-12"},
		"too long": {"old-password-1", strings.Repeat("a", 257), strings.Repeat("a", 257)},
	} {
		if validateNewPassword(c[0], c[1], c[2]) == "" {
			t.Fatalf("%s accepted", cur)
		}
	}
	if m := validateNewPassword("old-password-1", "a fine new pässword", "a fine new pässword"); m != "" {
		t.Fatalf("good password rejected: %s", m)
	}
}

func put(h http.Handler, c *http.Cookie, path, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("PUT", path, strings.NewReader(body))
	if c != nil {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestChangePasswordInApp(t *testing.T) {
	a := testApp(t)
	h := a.Handler()
	c1 := postLogin(h, testUser, "pw-very-private", nowCode()).Result().Cookies()[0]
	// a second device, signed in a second earlier
	old := &http.Cookie{Name: cookieName, Value: signSession(a.cfg.Secret, "1", time.Now().Add(sessionTTL-2*time.Second))}

	if w := put(h, nil, "/api/password", `{}`); w.Code != 401 {
		t.Fatalf("needs a session: %d", w.Code)
	}
	if w := put(h, c1, "/api/password", `{"current":"wrong","new":"brand-new-password","confirm":"brand-new-password"}`); w.Code != 403 {
		t.Fatalf("wrong current: %d", w.Code)
	}
	if w := put(h, c1, "/api/password", `{"current":"pw-very-private","new":"short","confirm":"short"}`); w.Code != 400 {
		t.Fatalf("weak new: %d", w.Code)
	}
	w := put(h, c1, "/api/password", `{"current":"pw-very-private","new":"brand-new-password","confirm":"brand-new-password"}`)
	if w.Code != 200 || len(w.Result().Cookies()) == 0 {
		t.Fatalf("change: %d %s", w.Code, w.Body)
	}
	fresh := w.Result().Cookies()[0]
	get := func(c *http.Cookie) int {
		r := httptest.NewRequest("GET", "/api/state", nil)
		r.AddCookie(c)
		rw := httptest.NewRecorder()
		h.ServeHTTP(rw, r)
		return rw.Code
	}
	if get(fresh) != 200 {
		t.Fatal("this device should stay signed in")
	}
	if get(old) != 401 {
		t.Fatal("other devices must be signed out")
	}
	// the hash is on disk, the plain password is not
	b, err := os.ReadFile(filepath.Join(a.users[0].dir, authFile))
	if err != nil || strings.Contains(string(b), "brand-new-password") || !strings.Contains(string(b), "pbkdf2-sha256") {
		t.Fatalf("auth.json: %s %v", b, err)
	}
	code := totpCode(testTOTP, uint64(time.Now().Unix()/30)+1) // the current step was used by the login above
	if w := postLogin(h, testUser, "pw-very-private", code); w.Code != 401 {
		t.Fatal("old password still works")
	}

	// survives a restart: a new App reading the same data dir
	cfg := a.cfg
	a2, err := newApp(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		for _, u := range a2.users {
			u.events.Close()
		}
	}()
	if !a2.users[0].checkPassword("brand-new-password") || a2.users[0].checkPassword("pw-very-private") {
		t.Fatal("new password not loaded after restart")
	}
	if a2.users[1].checkPassword("brand-new-password") || !a2.users[1].checkPassword("pw-second-user") {
		t.Fatal("account 2 affected by account 1's change")
	}
}

func TestChangePasswordFromLoginPage(t *testing.T) {
	a := testApp(t)
	h := a.Handler()
	post := func(v url.Values) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/login/password", strings.NewReader(v.Encode()))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("CF-Connecting-IP", "203.0.113.50")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	form := func(pass, code, nw, conf string) url.Values {
		return url.Values{"username": {testUser}, "password": {pass}, "code": {code}, "new": {nw}, "confirm": {conf}}
	}
	if w := post(form("wrong", nowCode(), "brand-new-password", "brand-new-password")); w.Code != 401 || !strings.Contains(w.Body.String(), "current password") {
		t.Fatalf("wrong current: %d", w.Code)
	}
	if w := post(form("pw-very-private", nowCode(), "brand-new-password", "different-password")); w.Code != 400 || !strings.Contains(w.Body.String(), "match") {
		t.Fatalf("mismatch: %d", w.Code)
	}
	if strings.Contains(post(form("wrong", "000000", "x", "x")).Body.String(), "pw-very-private") {
		t.Fatal("echoed a password")
	}
	// codes used above can't be reused; use the next step
	code := totpCode(testTOTP, uint64(time.Now().Unix()/30)+1)
	w := post(form("pw-very-private", code, "brand-new-password", "brand-new-password"))
	if w.Code != http.StatusSeeOther || w.Header().Get("Location") != "/" || len(w.Result().Cookies()) == 0 {
		t.Fatalf("change: %d %s", w.Code, w.Body)
	}
	if !a.users[0].checkPassword("brand-new-password") {
		t.Fatal("not changed")
	}
	if g := httptest.NewRecorder(); true {
		h.ServeHTTP(g, httptest.NewRequest("GET", "/login?change=1", nil))
		if !strings.Contains(g.Body.String(), `class="change"`) {
			t.Fatal("?change=1 should open the change form")
		}
	}
}
