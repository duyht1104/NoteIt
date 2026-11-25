package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"
)

const maxBody = 5 << 20

// Broker fans out change events to every open tab (Server-Sent Events).
type Broker struct {
	mu   sync.Mutex
	subs map[chan []byte]struct{}
	done chan struct{}
	once sync.Once
}

func newBroker() *Broker {
	return &Broker{subs: map[chan []byte]struct{}{}, done: make(chan struct{})}
}

func (b *Broker) subscribe() chan []byte {
	ch := make(chan []byte, 64)
	b.mu.Lock()
	b.subs[ch] = struct{}{}
	b.mu.Unlock()
	return ch
}

func (b *Broker) unsubscribe(ch chan []byte) {
	b.mu.Lock()
	if _, ok := b.subs[ch]; ok {
		delete(b.subs, ch)
		close(ch)
	}
	b.mu.Unlock()
}

// Publish sends {type, origin, ...fields}. origin is the sender's X-Client-Id, so a tab can
// ignore its own echoes. A subscriber that can't keep up is dropped; it reconnects and resyncs.
func (b *Broker) Publish(r *http.Request, typ string, fields map[string]any) {
	fields["type"] = typ
	fields["origin"] = clip(r.Header.Get("X-Client-Id"), 64)
	data, err := json.Marshal(fields)
	if err != nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	for ch := range b.subs {
		select {
		case ch <- data:
		default:
			delete(b.subs, ch)
			close(ch)
		}
	}
}

// Close ends every stream (graceful shutdown).
func (b *Broker) Close() { b.once.Do(func() { close(b.done) }) }

func (a *App) apiEvents(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	// a stream outlives the server's read/write timeouts
	rc.SetReadDeadline(time.Time{})
	rc.SetWriteDeadline(time.Time{})
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	ch := userOf(r).events.subscribe()
	defer userOf(r).events.unsubscribe(ch)
	io.WriteString(w, "retry: 2000\n\nevent: hello\ndata: {}\n\n")
	if rc.Flush() != nil {
		return
	}
	ping := time.NewTicker(25 * time.Second) // keeps proxies (Cloudflare: 100 s idle) from closing it
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-userOf(r).events.done:
			return
		case <-ping.C:
			io.WriteString(w, ": ping\n\n")
		case d, ok := <-ch:
			if !ok {
				return
			}
			fmt.Fprintf(w, "data: %s\n\n", d)
		}
		if rc.Flush() != nil {
			return
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// decode reads a JSON body of at most maxBody bytes, writing the error response itself.
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody)).Decode(v)
	if err == nil {
		return true
	}
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "body exceeds 5 MB"})
	} else {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON: " + err.Error()})
	}
	return false
}

func saved(w http.ResponseWriter, err error, v any) {
	if err != nil {
		logf("save failed: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "could not save"})
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (a *App) apiState(w http.ResponseWriter, r *http.Request) {
	b, err := userOf(r).store.State()
	if err != nil {
		saved(w, err, nil)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(b)
}

func (a *App) apiCreateNote(w http.ResponseWriter, r *http.Request) {
	var n Note
	if !decode(w, r, &n) {
		return
	}
	n, err := userOf(r).store.PutNote(n)
	saved(w, err, n)
	if err == nil {
		userOf(r).events.Publish(r, "note", map[string]any{"note": n})
	}
}

func (a *App) apiUpdateNote(w http.ResponseWriter, r *http.Request) {
	var p NotePatch
	if !decode(w, r, &p) {
		return
	}
	n, ok, err := userOf(r).store.UpdateNote(r.PathValue("id"), p)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "note not found"})
		return
	}
	if errors.Is(err, ErrConflict) {
		writeJSON(w, http.StatusConflict, n) // the current note; the client merges and retries
		return
	}
	if err != nil {
		saved(w, err, nil)
		return
	}
	if p.Patch != nil {
		// small messages both ways: the sender already has the text, the others get the edit
		saved(w, nil, map[string]any{"id": n.ID, "rev": n.Rev, "updated": n.Updated})
		userOf(r).events.Publish(r, "patch", map[string]any{"id": n.ID, "rev": n.Rev, "updated": n.Updated,
			"title": n.Title, "lang": n.Lang, "projectId": n.ProjectID, "s": p.Patch.S, "end": p.Patch.End, "text": p.Patch.Text})
		return
	}
	saved(w, nil, n)
	userOf(r).events.Publish(r, "note", map[string]any{"note": n})
}

func (a *App) apiDeleteNote(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := userOf(r).store.DeleteNote(id); err != nil {
		saved(w, err, nil)
		return
	}
	userOf(r).events.Publish(r, "noteDeleted", map[string]any{"id": id})
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) apiProjects(w http.ResponseWriter, r *http.Request) {
	var ps []Project
	if !decode(w, r, &ps) {
		return
	}
	ps, err := userOf(r).store.ReplaceProjects(ps)
	saved(w, err, ps)
	if err == nil {
		userOf(r).events.Publish(r, "projects", map[string]any{"projects": ps})
	}
}

func (a *App) apiPrefs(w http.ResponseWriter, r *http.Request) {
	var p json.RawMessage
	if !decode(w, r, &p) {
		return
	}
	if !isObject(p) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "prefs must be an object"})
		return
	}
	err := userOf(r).store.SetPrefs(p)
	saved(w, err, map[string]bool{"ok": true})
	if err == nil {
		userOf(r).events.Publish(r, "prefs", map[string]any{"prefs": p})
	}
}
