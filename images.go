package main

import (
	"crypto/rand"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Pasted / dropped images are stored per account in <data dir>/images and referenced from
// notes as /img/<name>. Only raster formats are accepted (no SVG: it can carry scripts).

const maxImage = 10 << 20

var (
	imgNameRe = regexp.MustCompile(`^[a-z2-7]{16}\.(png|jpg|gif|webp)$`)
	imgExt    = map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}
)

// POST /api/images: raw image bytes in the body → {"url": "/img/<name>"}.
func (a *App) apiUploadImage(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxImage))
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "image is over 10 MB"})
		return
	} else if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "couldn't read the image"})
		return
	}
	ext, ok := imgExt[http.DetectContentType(data)] // judged by the bytes, not the claimed type
	if !ok {
		writeJSON(w, http.StatusUnsupportedMediaType, map[string]string{"error": "only PNG, JPEG, GIF and WebP images"})
		return
	}
	b := make([]byte, 10)
	if _, err := rand.Read(b); err != nil {
		saved(w, err, nil)
		return
	}
	name := strings.ToLower(b32.EncodeToString(b)) + "." + ext
	dir := filepath.Join(userOf(r).dir, "images")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		saved(w, err, nil)
		return
	}
	if err := writeFileAtomic(filepath.Join(dir, name), data); err != nil {
		saved(w, err, nil)
		return
	}
	logf("image saved user=%s %s %d bytes", userOf(r).ID, name, len(data))
	writeJSON(w, http.StatusOK, map[string]string{"url": "/img/" + name})
}

// GET /img/{name}: serves an image of the signed-in account only.
func (a *App) image(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if !imgNameRe.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	path := filepath.Join(userOf(r).dir, "images", name)
	f, err := os.Open(path)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable") // names never change
	w.Header().Set("Content-Disposition", "inline")
	http.ServeContent(w, r, name, st.ModTime(), f)
}
