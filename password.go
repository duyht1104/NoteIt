package main

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// A password changed in the app is stored as a PBKDF2 hash in <account data dir>/auth.json and
// takes precedence over the .env password. Deleting auth.json resets the account to the .env password.

const (
	pbkdf2Iter    = 600_000
	minPassword   = 12
	maxPassword   = 256
	authFile      = "auth.json"
	errPwMismatch = "The new passwords don't match."
)

type authState struct {
	PasswordHash string `json:"passwordHash"`
	ChangedAt    int64  `json:"changedAt"` // unix seconds; sessions issued before this are rejected
}

func hashPassword(pw string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	k, err := pbkdf2.Key(sha256.New, pw, salt, pbkdf2Iter, 32)
	if err != nil {
		return "", err
	}
	enc := base64.RawStdEncoding
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", pbkdf2Iter, enc.EncodeToString(salt), enc.EncodeToString(k)), nil
}

func checkHash(pw, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2-sha256" {
		return false
	}
	iter, err := strconv.Atoi(parts[1])
	salt, err2 := base64.RawStdEncoding.DecodeString(parts[2])
	want, err3 := base64.RawStdEncoding.DecodeString(parts[3])
	if err != nil || err2 != nil || err3 != nil || iter < 1 || iter > 10_000_000 {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, pw, salt, iter, len(want))
	return err == nil && subtle.ConstantTimeCompare(got, want) == 1
}

// dummyHash keeps a login for an unknown account as slow as one for a real account.
var dummyHash, _ = hashPassword("klout-notes-timing-equalizer")

func (u *User) loadAuth() error {
	b, err := os.ReadFile(filepath.Join(u.dir, authFile))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	var st authState
	if err := json.Unmarshal(b, &st); err != nil {
		return fmt.Errorf("%s: %w", filepath.Join(u.dir, authFile), err)
	}
	u.auth = st
	return nil
}

// checkPassword compares against the in-app password if one was set, else the .env password.
func (u *User) checkPassword(pw string) bool {
	u.mu.Lock()
	h := u.auth.PasswordHash
	u.mu.Unlock()
	if h != "" {
		return checkHash(pw, h)
	}
	checkHash(pw, dummyHash) // same cost either way
	return equalSecret(pw, u.Password)
}

func (u *User) changedAt() int64 {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.auth.ChangedAt
}

// validateNewPassword returns a user-facing message, or "" if the new password is acceptable.
func validateNewPassword(cur, next, confirm string) string {
	switch {
	case next != confirm:
		return errPwMismatch
	case utf8.RuneCountInString(next) < minPassword:
		return fmt.Sprintf("Use at least %d characters.", minPassword)
	case len(next) > maxPassword:
		return fmt.Sprintf("Use at most %d characters.", maxPassword)
	case next == cur:
		return "The new password must be different from the current one."
	case strings.TrimSpace(next) != next:
		return "The password can't start or end with a space."
	}
	return ""
}

// setPassword stores the new hash atomically and signs out every existing session.
func (u *User) setPassword(pw string, now time.Time) error {
	h, err := hashPassword(pw)
	if err != nil {
		return err
	}
	st := authState{PasswordHash: h, ChangedAt: now.Unix()}
	b, _ := json.MarshalIndent(st, "", "  ")
	if err := writeFileAtomic(filepath.Join(u.dir, authFile), b); err != nil {
		return err
	}
	u.mu.Lock()
	u.auth = st
	u.mu.Unlock()
	return nil
}

func writeFileAtomic(path string, data []byte) error {
	tmp := path + ".tmp"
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
	return os.Rename(tmp, path)
}

// signIn issues a fresh session cookie for u.
func (a *App) signIn(w http.ResponseWriter, u *User) {
	a.setCookie(w, signSession(a.cfg.Secret, u.ID, time.Now().Add(sessionTTL)), int(sessionTTL/time.Second))
}

// POST /login/password: change a password from the login page (email + current password + code + new).
func (a *App) loginChangePassword(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	fail := func(status int, msg string) { a.renderLogin(w, status, "change", msg) }
	if !a.limiter.Allowed(ip) {
		fail(http.StatusTooManyRequests, "Too many attempts. Try again in 10 minutes.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	u, ok := a.verifyCredentials(r.PostFormValue("username"), r.PostFormValue("password"), r.PostFormValue("code"))
	if !ok {
		a.limiter.Fail(ip)
		logf("password change failed ip=%s", ip)
		fail(http.StatusUnauthorized, "Incorrect username, current password or code.")
		return
	}
	if msg := validateNewPassword(r.PostFormValue("password"), r.PostFormValue("new"), r.PostFormValue("confirm")); msg != "" {
		fail(http.StatusBadRequest, msg+" Use a new 6-digit code to try again.")
		return
	}
	if err := u.setPassword(r.PostFormValue("new"), time.Now()); err != nil {
		logf("password change save failed: %v", err)
		fail(http.StatusInternalServerError, "Couldn't save the new password. Try again.")
		return
	}
	a.limiter.Reset(ip)
	a.signIn(w, u)
	logf("password changed user=%s ip=%s (login page)", u.ID, ip)
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

// PUT /api/password: change the signed-in account's password ({current, new, confirm}).
func (a *App) apiChangePassword(w http.ResponseWriter, r *http.Request) {
	ip, u := clientIP(r), userOf(r)
	if !a.limiter.Allowed(ip) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "Too many attempts. Try again in 10 minutes."})
		return
	}
	var body struct{ Current, New, Confirm string }
	if !decode(w, r, &body) {
		return
	}
	if !u.checkPassword(body.Current) {
		a.limiter.Fail(ip)
		logf("password change failed user=%s ip=%s", u.ID, ip)
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "The current password is incorrect."})
		return
	}
	if msg := validateNewPassword(body.Current, body.New, body.Confirm); msg != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg})
		return
	}
	if err := u.setPassword(body.New, time.Now()); err != nil {
		logf("password change save failed: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Couldn't save the new password. Try again."})
		return
	}
	a.limiter.Reset(ip)
	a.signIn(w, u) // this device stays signed in; every other session is now invalid
	logf("password changed user=%s ip=%s (settings)", u.ID, ip)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
