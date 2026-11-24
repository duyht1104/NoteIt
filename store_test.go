package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	log.SetOutput(io.Discard)
	os.Exit(m.Run())
}

func strp(s string) *string { return &s }

func TestStoreSeedAndRoundTrip(t *testing.T) {
	dir := t.TempDir()
	s, err := OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.db.Notes) != 1 || s.db.Notes[0].Title != "Welcome.md" || len(s.db.Projects) != 1 {
		t.Fatalf("unexpected seed: %+v", s.db)
	}
	pid := s.db.Projects[0].ID
	n, err := s.PutNote(Note{Title: "main.go", Content: "package main\n", ProjectID: strp(pid)})
	if err != nil {
		t.Fatal(err)
	}
	if !idRe.MatchString(n.ID) || n.Updated == 0 {
		t.Fatalf("bad note %+v", n)
	}
	if _, ok, err := s.UpdateNote(n.ID, NotePatch{Content: strp("package x\n"), ProjectID: json.RawMessage(`null`)}); !ok || err != nil {
		t.Fatal(ok, err)
	}
	ps, err := s.ReplaceProjects([]Project{{ID: pid, Name: "renamed", Memo: "ip 10.0.0.1", Tasks: []Task{{Text: "a", Status: "bogus"}}}})
	if err != nil || ps[0].Tasks[0].Status != "todo" || !idRe.MatchString(ps[0].Tasks[0].ID) {
		t.Fatalf("normalize failed: %+v %v", ps, err)
	}
	if err := s.SetPrefs(json.RawMessage(`{"theme":"dark"}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.SetPrefs(json.RawMessage(`[1]`)); err == nil {
		t.Fatal("array prefs accepted")
	}
	if _, err := os.Stat(filepath.Join(dir, "db.json.tmp")); !os.IsNotExist(err) {
		t.Fatal("tmp file left behind")
	}

	s2, err := OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	var got *Note
	for i := range s2.db.Notes {
		if s2.db.Notes[i].ID == n.ID {
			got = &s2.db.Notes[i]
		}
	}
	if got == nil || got.Content != "package x\n" || got.ProjectID != nil {
		t.Fatalf("reload: %+v", got)
	}
	var prefs map[string]string
	json.Unmarshal(s2.db.Prefs, &prefs)
	if s2.db.Projects[0].Name != "renamed" || s2.db.Projects[0].Memo != "ip 10.0.0.1" || prefs["theme"] != "dark" {
		t.Fatalf("reload: %+v %s", s2.db.Projects, s2.db.Prefs)
	}
}

func TestStoreUpsertAndDelete(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	n, _ := s.PutNote(Note{ID: "n_abcdefgh", Title: "a.md"})
	if n.ID != "n_abcdefgh" {
		t.Fatal("client id not kept")
	}
	s.PutNote(Note{ID: "n_abcdefgh", Title: "b.md"})
	if c := len(s.db.Notes); c != 2 {
		t.Fatalf("upsert duplicated: %d notes", c)
	}
	s.DeleteNote(n.ID)
	s.DeleteNote(n.ID) // idempotent
	if _, ok, _ := s.UpdateNote(n.ID, NotePatch{}); ok {
		t.Fatal("deleted note still updatable")
	}
}

func TestDanglingProjectBecomesNull(t *testing.T) {
	dir := t.TempDir()
	raw := `{"version":1,"notes":[{"id":"n_aaaaaaaa","title":"x","projectId":"p_gone0000","content":""}],"projects":[]}`
	os.WriteFile(filepath.Join(dir, "db.json"), []byte(raw), 0o600)
	s, err := OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if s.db.Notes[0].ProjectID != nil || s.db.Notes[0].Lang != "auto" || !isObject(s.db.Prefs) {
		t.Fatalf("not normalized: %+v", s.db)
	}
	// deleting a project unlinks its notes
	s.ReplaceProjects([]Project{{ID: "p_keep0000", Name: "k"}})
	s.UpdateNote("n_aaaaaaaa", NotePatch{ProjectID: json.RawMessage(`"p_keep0000"`)})
	s.ReplaceProjects([]Project{})
	if s.db.Notes[0].ProjectID != nil {
		t.Fatal("link survived project deletion")
	}
}

func TestConcurrentSaves(t *testing.T) {
	dir := t.TempDir()
	s, _ := OpenStore(dir)
	var wg sync.WaitGroup
	for i := 0; i < 40; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			n, err := s.PutNote(Note{Title: fmt.Sprintf("n%d.txt", i)})
			if err != nil {
				t.Error(err)
				return
			}
			if _, _, err := s.UpdateNote(n.ID, NotePatch{Content: strp(fmt.Sprint("body ", i))}); err != nil {
				t.Error(err)
			}
			s.ReplaceProjects([]Project{{ID: "p_shared00", Name: fmt.Sprint("p", i)}})
			s.State()
		}(i)
	}
	wg.Wait()
	s2, err := OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(s2.db.Notes) != 41 {
		t.Fatalf("want 41 notes, got %d", len(s2.db.Notes))
	}
	for _, n := range s2.db.Notes[1:] {
		if n.Content == "" {
			t.Fatalf("lost update for %s", n.Title)
		}
	}
}

func TestDailyBackupRotation(t *testing.T) {
	dir := t.TempDir()
	s, _ := OpenStore(dir)
	day := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 20; i++ {
		d := day.AddDate(0, 0, i)
		s.now = func() time.Time { return d }
		s.PutNote(Note{Title: "x"})
		s.PutNote(Note{Title: "y"}) // second write that day: no new backup
	}
	files, _ := filepath.Glob(filepath.Join(dir, "backups", "db-*.json"))
	if len(files) != keepBackups {
		t.Fatalf("want %d backups, got %d", keepBackups, len(files))
	}
	if filepath.Base(files[len(files)-1]) != "db-20260120.json" {
		t.Fatalf("newest backup is %s", files[len(files)-1])
	}
}
