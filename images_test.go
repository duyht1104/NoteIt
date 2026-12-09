package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestImages(t *testing.T) {
	a := testApp(t)
	h := a.Handler()
	c1 := postLogin(h, testUser, "pw-very-private", nowCode()).Result().Cookies()[0]
	c2 := postLogin(h, "second@example.org", "pw-second-user", totpCode(testTOTP2, uint64(time.Now().Unix()/30))).Result().Cookies()[0]
	do := func(method, path string, body []byte, c *http.Cookie) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, bytes.NewReader(body))
		if c != nil {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	png := append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"), bytes.Repeat([]byte{1}, 64)...)

	if w := do("POST", "/api/images", png, nil); w.Code != 401 {
		t.Fatalf("upload needs a session: %d", w.Code)
	}
	w := do("POST", "/api/images", png, c1)
	var res struct{ URL string }
	json.Unmarshal(w.Body.Bytes(), &res)
	if w.Code != 200 || !strings.HasPrefix(res.URL, "/img/") || !strings.HasSuffix(res.URL, ".png") {
		t.Fatalf("upload: %d %s", w.Code, w.Body)
	}
	g := do("GET", res.URL, nil, c1)
	if g.Code != 200 || !bytes.Equal(g.Body.Bytes(), png) || g.Header().Get("Content-Type") != "image/png" || g.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("get: %d %q", g.Code, g.Header().Get("Content-Type"))
	}
	if g := do("GET", res.URL, nil, c2); g.Code != 404 {
		t.Fatalf("other account can read the image: %d", g.Code)
	}
	if g := do("GET", res.URL, nil, nil); g.Code != http.StatusSeeOther {
		t.Fatalf("anonymous image read: %d", g.Code)
	}
	for _, bad := range [][]byte{[]byte("just text"), []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)} {
		if w := do("POST", "/api/images", bad, c1); w.Code != http.StatusUnsupportedMediaType {
			t.Fatalf("%q accepted: %d", bad[:9], w.Code)
		}
	}
	if w := do("POST", "/api/images", append(png, make([]byte, maxImage)...), c1); w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversize: %d", w.Code)
	}
	for _, p := range []string{"/img/..%2fdb.json", "/img/abc.png", "/img/" + strings.Repeat("a", 16) + ".svg"} {
		if g := do("GET", p, nil, c1); g.Code != 404 {
			t.Fatalf("%s: %d", p, g.Code)
		}
	}
}
