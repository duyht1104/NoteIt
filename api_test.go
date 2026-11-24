package main

import (
	"bufio"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestNoteRevConflict(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	n, _ := s.PutNote(Note{Title: "a.md", Content: "base"})
	if n.Rev != 1 {
		t.Fatalf("new note rev %d", n.Rev)
	}
	n2, _, err := s.UpdateNote(n.ID, NotePatch{Content: strp("device A"), BaseRev: 1})
	if err != nil || n2.Rev != 2 {
		t.Fatalf("update: rev %d err %v", n2.Rev, err)
	}
	cur, ok, err := s.UpdateNote(n.ID, NotePatch{Content: strp("device B"), BaseRev: 1})
	if !ok || err != ErrConflict || cur.Content != "device A" || cur.Rev != 2 {
		t.Fatalf("stale edit should conflict and return the current note: %+v %v", cur, err)
	}
	if n3, _, err := s.UpdateNote(n.ID, NotePatch{Content: strp("no base")}); err != nil || n3.Rev != 3 {
		t.Fatalf("baseRev 0 means last write wins: %v", err)
	}
	if up, _ := s.PutNote(Note{ID: n.ID, Title: "a.md"}); up.Rev != 4 {
		t.Fatalf("upsert should bump rev, got %d", up.Rev)
	}
}

func TestPatchEdits(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	n, _ := s.PutNote(Note{Title: "p.txt", Content: "a😀b"}) // 😀 is 2 UTF-16 units, like in JS
	// replace "b" (UTF-16 offset 3..4) with "c!"
	n2, _, err := s.UpdateNote(n.ID, NotePatch{Patch: &TextPatch{S: 3, End: 4, Text: "c!"}, BaseRev: n.Rev})
	if err != nil || n2.Content != "a😀c!" || n2.Rev != 2 {
		t.Fatalf("patch: %q rev %d %v", n2.Content, n2.Rev, err)
	}
	if _, _, err := s.UpdateNote(n.ID, NotePatch{Patch: &TextPatch{S: 0, End: 0, Text: "x"}, BaseRev: 1}); err != ErrConflict {
		t.Fatal("patch on a stale base must conflict")
	}
	if _, _, err := s.UpdateNote(n.ID, NotePatch{Patch: &TextPatch{S: 0, End: 0, Text: "x"}}); err != ErrConflict {
		t.Fatal("patch without a base must conflict")
	}
	if _, _, err := s.UpdateNote(n.ID, NotePatch{Patch: &TextPatch{S: 2, End: 99}, BaseRev: 2}); err != ErrConflict {
		t.Fatal("out-of-range patch must be rejected")
	}
	if got := s.db.Notes[1].Content; got != "a😀c!" {
		t.Fatalf("rejected patches changed the note: %q", got)
	}
}

// Two "devices": B listens on /api/events while A edits; B must see A's change, A must not get its own echo filtered wrong.
func TestEventsStream(t *testing.T) {
	a := testApp(t)
	srv := httptest.NewServer(a.Handler())
	defer srv.Close()
	defer a.events.Close()
	login := postLogin(a.Handler(), testUser, "pw-very-private", nowCode())
	cookie := login.Result().Cookies()[0]

	req, _ := http.NewRequest("GET", srv.URL+"/api/events", nil)
	req.AddCookie(cookie)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if ct := res.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("content-type %q", ct)
	}
	lines := make(chan string, 100)
	go func() {
		sc := bufio.NewScanner(res.Body)
		sc.Buffer(make([]byte, 1<<20), 1<<20)
		for sc.Scan() {
			lines <- sc.Text()
		}
		close(lines)
	}()
	next := func(prefix string) string {
		for {
			select {
			case l, ok := <-lines:
				if !ok {
					t.Fatal("stream closed")
				}
				if strings.HasPrefix(l, prefix) {
					return strings.TrimPrefix(l, prefix)
				}
			case <-time.After(3 * time.Second):
				t.Fatalf("timed out waiting for %q", prefix)
			}
		}
	}
	if next("event: ") != "hello" || next("data: ") != "{}" {
		t.Fatal("no hello")
	}

	body := `{"title":"sync.md","content":"from A"}`
	put, _ := http.NewRequest("POST", srv.URL+"/api/notes", strings.NewReader(body))
	put.AddCookie(cookie)
	put.Header.Set("X-Client-Id", "c_deviceA")
	if r, err := http.DefaultClient.Do(put); err != nil || r.StatusCode != 200 {
		t.Fatalf("create: %v %v", err, r)
	}
	var ev struct {
		Type, Origin string
		Note         Note
	}
	if err := json.Unmarshal([]byte(next("data: ")), &ev); err != nil {
		t.Fatal(err)
	}
	if ev.Type != "note" || ev.Origin != "c_deviceA" || ev.Note.Content != "from A" || ev.Note.Rev != 1 {
		t.Fatalf("event: %+v", ev)
	}

	// stale edit -> 409 with the current note, and no event
	stale, _ := http.NewRequest("PUT", srv.URL+"/api/notes/"+ev.Note.ID, strings.NewReader(`{"content":"x","baseRev":7}`))
	stale.AddCookie(cookie)
	r, _ := http.DefaultClient.Do(stale)
	var cur Note
	json.NewDecoder(r.Body).Decode(&cur)
	if r.StatusCode != http.StatusConflict || cur.Content != "from A" {
		t.Fatalf("stale edit: %d %+v", r.StatusCode, cur)
	}

	// a patch edit: small response, broadcast as a patch event
	pr, _ := http.NewRequest("PUT", srv.URL+"/api/notes/"+ev.Note.ID, strings.NewReader(`{"patch":{"s":4,"end":6,"text":"🙂 B"},"baseRev":1}`))
	pr.AddCookie(cookie)
	pr.Header.Set("X-Client-Id", "c_deviceB")
	r, _ = http.DefaultClient.Do(pr)
	var small map[string]any
	json.NewDecoder(r.Body).Decode(&small)
	if r.StatusCode != 200 || small["rev"] != 2.0 || small["content"] != nil {
		t.Fatalf("patch response: %d %v", r.StatusCode, small)
	}
	var pe struct {
		Type, Origin, Text string
		S, End, Rev        int
	}
	json.Unmarshal([]byte(next("data: ")), &pe)
	if pe.Type != "patch" || pe.Origin != "c_deviceB" || pe.S != 4 || pe.End != 6 || pe.Text != "🙂 B" || pe.Rev != 2 {
		t.Fatalf("patch event: %+v", pe)
	}

	// events need a session
	anon, _ := http.Get(srv.URL + "/api/events")
	if anon.StatusCode != 401 {
		t.Fatalf("anonymous events: %d", anon.StatusCode)
	}
}
