package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
	"unicode/utf8"
)

type Note struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Lang      string  `json:"lang"`
	ProjectID *string `json:"projectId"`
	Content   string  `json:"content"`
	Created   int64   `json:"created"`
	Updated   int64   `json:"updated"`
	Rev       int64   `json:"rev"` // bumped on every write; used to detect concurrent edits
}

type Task struct {
	ID     string `json:"id"`
	Text   string `json:"text"`
	Status string `json:"status"`
}

type Project struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Memo  string `json:"memo"`
	Tasks []Task `json:"tasks"`
}

type DB struct {
	Version  int             `json:"version"`
	Notes    []Note          `json:"notes"`
	Projects []Project       `json:"projects"`
	Prefs    json.RawMessage `json:"prefs"`
}

// NotePatch is the body of PUT /api/notes/{id}. Nil fields are left unchanged.
// ProjectID is raw so that an explicit null (unlink) differs from "absent".
// BaseRev, when > 0, is the rev the client's edit is based on; a mismatch is a conflict.
type NotePatch struct {
	Title     *string         `json:"title"`
	Lang      *string         `json:"lang"`
	ProjectID json.RawMessage `json:"projectId"`
	Content   *string         `json:"content"`
	Patch     *TextPatch      `json:"patch"` // instead of Content: an edit to the BaseRev content
	BaseRev   int64           `json:"baseRev"`
}

// TextPatch replaces content[S:End] with Text. Offsets are UTF-16 code units, as in JavaScript.
type TextPatch struct {
	S    int    `json:"s"`
	End  int    `json:"end"`
	Text string `json:"text"`
}

func (p *TextPatch) apply(s string) (string, bool) {
	u := utf16.Encode([]rune(s))
	if p.S < 0 || p.End < p.S || p.End > len(u) {
		return "", false
	}
	out := make([]uint16, 0, len(u)-(p.End-p.S)+len(p.Text))
	out = append(out, u[:p.S]...)
	out = append(out, utf16.Encode([]rune(p.Text))...)
	out = append(out, u[p.End:]...)
	return string(utf16.Decode(out)), true
}

// ErrConflict means the note changed since the client's base revision.
var ErrConflict = errors.New("note changed on another device")

const keepBackups = 14

var (
	idRe         = regexp.MustCompile(`^[a-z]_[a-z0-9]{4,32}$`)
	defaultPrefs = json.RawMessage(`{"theme":"auto","wrap":false,"tabSize":4,"softTabs":false,"fontSize":13,"lint":true,"problems":true,"sidebar":true,"mdView":"split"}`)
	b32          = base32.StdEncoding.WithPadding(base32.NoPadding)
)

// newID returns prefix + "_" + 8 lowercase base32 chars from crypto/rand.
func newID(prefix string) string {
	b := make([]byte, 5)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return prefix + "_" + strings.ToLower(b32.EncodeToString(b))
}

type Store struct {
	mu        sync.RWMutex
	dir       string
	db        DB
	backupDay string
	now       func() time.Time
}

func OpenStore(dir string) (*Store, error) {
	s := &Store{dir: dir, now: time.Now}
	if err := os.MkdirAll(filepath.Join(dir, "backups"), 0o700); err != nil {
		return nil, err
	}
	data, err := os.ReadFile(s.path())
	switch {
	case errors.Is(err, fs.ErrNotExist):
		s.db = seed(s.now())
		s.normalize()
		s.mu.Lock()
		defer s.mu.Unlock()
		return s, s.saveLocked()
	case err != nil:
		return nil, err
	}
	if err := json.Unmarshal(data, &s.db); err != nil {
		return nil, fmt.Errorf("%s: %w", s.path(), err)
	}
	s.normalize()
	return s, nil
}

func (s *Store) path() string { return filepath.Join(s.dir, "db.json") }

func (s *Store) ms() int64 { return s.now().UnixMilli() }

func seed(t time.Time) DB {
	ms := t.UnixMilli()
	return DB{
		Version: 1,
		Notes: []Note{{
			ID: newID("n"), Title: "Welcome.md", Lang: "auto", Content: welcome, Created: ms, Updated: ms,
		}},
		Projects: []Project{{ID: newID("p"), Name: "project 1", Tasks: []Task{}}},
		Prefs:    defaultPrefs,
	}
}

const welcome = "# Welcome to Klout Notes\n\n" +
	"The title is the filename: `main.go`, `Ideas.md`, `Dockerfile`… The extension picks the language.\n\n" +
	"| Shortcut | Action |\n|---|---|\n" +
	"| Ctrl+K | Search & commands |\n" +
	"| Alt+1 / Alt+2 | Notes / Projects |\n" +
	"| Alt+N | New note |\n" +
	"| Ctrl+F | Find & replace |\n" +
	"| Ctrl+Space | Autocomplete |\n" +
	"| Ctrl+/ | Toggle comment |\n" +
	"| Alt+Z | Wrap lines |\n" +
	"| Ctrl+S | Save now |\n\n" +
	"- [x] Notes save automatically\n" +
	"- [ ] Link a note to a project from the editor bar\n\n" +
	"```mermaid\nflowchart LR\n  N[Notes] --> P[Projects]\n```\n"

// normalize repairs anything a hand-edited or older file could contain.
// Callers must hold the write lock (or own s exclusively).
func (s *Store) normalize() {
	d := &s.db
	d.Version = 1
	if d.Notes == nil {
		d.Notes = []Note{}
	}
	if d.Projects == nil {
		d.Projects = []Project{}
	}
	d.Projects = normProjects(d.Projects)
	seen := map[string]bool{}
	for i := range d.Notes {
		n := &d.Notes[i]
		if !idRe.MatchString(n.ID) || seen[n.ID] {
			n.ID = newID("n")
		}
		seen[n.ID] = true
		normNote(n)
		if n.Rev < 1 {
			n.Rev = 1
		}
	}
	s.fixLinks()
	if !isObject(d.Prefs) {
		d.Prefs = defaultPrefs
	}
}

func normNote(n *Note) {
	n.Title = clip(n.Title, 255)
	n.Lang = clip(n.Lang, 40)
	if n.Lang == "" {
		n.Lang = "auto"
	}
	if n.ProjectID != nil && *n.ProjectID == "" {
		n.ProjectID = nil
	}
}

func normProjects(ps []Project) []Project {
	if ps == nil {
		return []Project{}
	}
	seen := map[string]bool{}
	for i := range ps {
		p := &ps[i]
		if !idRe.MatchString(p.ID) || seen[p.ID] {
			p.ID = newID("p")
		}
		seen[p.ID] = true
		p.Name = clip(strings.TrimSpace(p.Name), 200)
		if p.Name == "" {
			p.Name = "Untitled project"
		}
		if p.Tasks == nil {
			p.Tasks = []Task{}
		}
		for j := range p.Tasks {
			t := &p.Tasks[j]
			if !idRe.MatchString(t.ID) || seen[t.ID] {
				t.ID = newID("t")
			}
			seen[t.ID] = true
			t.Text = clip(t.Text, 2000)
			if t.Status != "todo" && t.Status != "doing" && t.Status != "done" {
				t.Status = "todo"
			}
		}
	}
	return ps
}

// fixLinks sets dangling projectIds to null.
func (s *Store) fixLinks() {
	ids := map[string]bool{}
	for _, p := range s.db.Projects {
		ids[p.ID] = true
	}
	for i := range s.db.Notes {
		if pid := s.db.Notes[i].ProjectID; pid != nil && !ids[*pid] {
			s.db.Notes[i].ProjectID = nil
		}
	}
}

func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	s = s[:n]
	for len(s) > 0 && !utf8.ValidString(s) {
		s = s[:len(s)-1]
	}
	return s
}

func isObject(b json.RawMessage) bool {
	var m map[string]any
	return len(b) > 0 && json.Unmarshal(b, &m) == nil && m != nil
}

// State returns {notes, projects, prefs} as JSON.
func (s *Store) State() ([]byte, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return json.Marshal(struct {
		Notes    []Note          `json:"notes"`
		Projects []Project       `json:"projects"`
		Prefs    json.RawMessage `json:"prefs"`
	}{s.db.Notes, s.db.Projects, s.db.Prefs})
}

// PutNote creates a note, or replaces it if n.ID already exists (the client
// re-creates deleted notes with their old id on Undo).
func (s *Store) PutNote(n Note) (Note, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.ms()
	if !idRe.MatchString(n.ID) {
		n.ID = newID("n")
	}
	if n.Created <= 0 || n.Created > now {
		n.Created = now
	}
	n.Updated = now
	normNote(&n)
	if n.ProjectID != nil && !s.hasProject(*n.ProjectID) {
		n.ProjectID = nil
	}
	n.Rev = 1
	if i := s.noteIndex(n.ID); i >= 0 {
		n.Rev = s.db.Notes[i].Rev + 1
		s.db.Notes[i] = n
	} else {
		s.db.Notes = append(s.db.Notes, n)
	}
	return n, s.saveLocked()
}

// UpdateNote applies a patch. ok is false if the note doesn't exist.
func (s *Store) UpdateNote(id string, p NotePatch) (n Note, ok bool, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := s.noteIndex(id)
	if i < 0 {
		return Note{}, false, nil
	}
	n = s.db.Notes[i]
	if (p.BaseRev > 0 || p.Patch != nil) && p.BaseRev != n.Rev {
		return n, true, ErrConflict
	}
	if p.Patch != nil {
		c, ok := p.Patch.apply(n.Content)
		if !ok { // can't happen with a correct client; the conflict path resends against the current note
			return n, true, ErrConflict
		}
		p.Content = &c
	}
	if p.Title != nil {
		n.Title = *p.Title
	}
	if p.Lang != nil {
		n.Lang = *p.Lang
	}
	if p.Content != nil {
		n.Content = *p.Content
	}
	if len(p.ProjectID) > 0 {
		var pid *string
		if err := json.Unmarshal(p.ProjectID, &pid); err != nil {
			return Note{}, true, err
		}
		if pid != nil && !s.hasProject(*pid) {
			pid = nil
		}
		n.ProjectID = pid
	}
	normNote(&n)
	n.Updated = s.ms()
	n.Rev++
	s.db.Notes[i] = n
	return n, true, s.saveLocked()
}

func (s *Store) DeleteNote(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := s.noteIndex(id)
	if i < 0 {
		return nil
	}
	s.db.Notes = append(s.db.Notes[:i], s.db.Notes[i+1:]...)
	return s.saveLocked()
}

func (s *Store) ReplaceProjects(ps []Project) ([]Project, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.db.Projects = normProjects(ps)
	s.fixLinks()
	return s.db.Projects, s.saveLocked()
}

func (s *Store) SetPrefs(p json.RawMessage) error {
	if !isObject(p) {
		return errors.New("prefs must be a JSON object")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var buf bytes.Buffer
	if err := json.Compact(&buf, p); err != nil {
		return err
	}
	s.db.Prefs = buf.Bytes()
	return s.saveLocked()
}

func (s *Store) noteIndex(id string) int {
	for i := range s.db.Notes {
		if s.db.Notes[i].ID == id {
			return i
		}
	}
	return -1
}

func (s *Store) hasProject(id string) bool {
	for _, p := range s.db.Projects {
		if p.ID == id {
			return true
		}
	}
	return false
}

// saveLocked writes db.json atomically: tmp file, fsync, rename.
func (s *Store) saveLocked() error {
	data, err := json.MarshalIndent(s.db, "", "  ")
	if err != nil {
		return err
	}
	if err := s.backupLocked(); err != nil {
		logf("backup failed: %v", err)
	}
	tmp := s.path() + ".tmp"
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, s.path()); err != nil {
		return err
	}
	if d, err := os.Open(s.dir); err == nil { // persist the rename; not supported on Windows
		d.Sync()
		d.Close()
	}
	return nil
}

// backupLocked copies the current db.json to backups/db-YYYYMMDD.json on the
// first write of each day and keeps the newest keepBackups files.
func (s *Store) backupLocked() error {
	day := s.now().Format("20060102")
	if s.backupDay == day {
		return nil
	}
	s.backupDay = day
	dst := filepath.Join(s.dir, "backups", "db-"+day+".json")
	if _, err := os.Stat(dst); err == nil {
		return nil
	}
	src, err := os.Open(s.path())
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	defer src.Close()
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	if _, err = io.Copy(out, src); err == nil {
		err = out.Sync()
	}
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	old, _ := filepath.Glob(filepath.Join(s.dir, "backups", "db-*.json"))
	sort.Strings(old)
	for len(old) > keepBackups {
		os.Remove(old[0])
		old = old[1:]
	}
	return nil
}
