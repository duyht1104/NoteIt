package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"html"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

var version = "dev"

//go:embed web
var embedded embed.FS

type Config struct {
	Username, Password string
	Secret             []byte
	TOTPKey            []byte
	DataDir, Addr      string
	CookieSecure       bool
}

type App struct {
	cfg       Config
	store     *Store
	limiter   *limiter
	events    *Broker
	totpMu    sync.Mutex
	totpLast  uint64 // last accepted TOTP step
	hash      string // content hash of web/, used in /static/{hash}/ URLs
	web       fs.FS
	indexHTML string
	loginHTML string
}

func main() {
	healthcheck := flag.Bool("healthcheck", false, "check http://127.0.0.1:<port>/healthz and exit 0 if healthy")
	flag.Parse()
	log.SetOutput(os.Stdout)
	log.SetFlags(log.Ldate | log.Ltime | log.LUTC)

	if *healthcheck {
		os.Exit(runHealthcheck(env("ADDR", ":8080")))
	}
	cfg, err := loadConfig()
	if err != nil {
		fmt.Fprintln(os.Stderr, "klout-notes: "+err.Error())
		os.Exit(2)
	}
	store, err := OpenStore(cfg.DataDir)
	if err != nil {
		fmt.Fprintln(os.Stderr, "klout-notes: open store: "+err.Error())
		os.Exit(1)
	}
	app, err := newApp(cfg, store)
	if err != nil {
		fmt.Fprintln(os.Stderr, "klout-notes: "+err.Error())
		os.Exit(1)
	}

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           app.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	srv.RegisterOnShutdown(app.events.Close) // end live streams so Shutdown doesn't wait on them
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		logf("klout-notes %s listening on %s, data in %s", version, cfg.Addr, cfg.DataDir)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logf("server: %v", err)
			os.Exit(1)
		}
	}()
	<-ctx.Done()
	logf("shutting down")
	// Every write is saved synchronously, so waiting for in-flight requests flushes everything.
	sctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := srv.Shutdown(sctx); err != nil {
		logf("shutdown: %v", err)
	}
	store.mu.Lock() // block until any write that slipped past Shutdown has finished
	logf("stopped")
}

func logf(format string, args ...any) { log.Printf(format, args...) }

func env(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func loadConfig() (Config, error) {
	c := Config{
		Username:     os.Getenv("APP_USERNAME"),
		Password:     os.Getenv("APP_PASSWORD"),
		Secret:       []byte(os.Getenv("APP_SECRET")),
		DataDir:      env("DATA_DIR", "./data"),
		Addr:         env("ADDR", ":8080"),
		CookieSecure: env("COOKIE_SECURE", "true") != "false",
	}
	var missing []string
	if c.Username == "" {
		missing = append(missing, "APP_USERNAME")
	}
	if c.Password == "" {
		missing = append(missing, "APP_PASSWORD")
	}
	if len(c.Secret) == 0 {
		missing = append(missing, "APP_SECRET")
	}
	totp := os.Getenv("APP_TOTP_SECRET")
	if totp == "" {
		missing = append(missing, "APP_TOTP_SECRET")
	}
	if len(missing) > 0 {
		return c, fmt.Errorf("missing required env: %s (see .env.example)", strings.Join(missing, ", "))
	}
	if len(c.Secret) < 32 {
		return c, errors.New("APP_SECRET must be at least 32 characters (use: openssl rand -hex 32)")
	}
	key, err := parseTOTPSecret(totp)
	if err != nil || len(key) < 16 {
		return c, errors.New("APP_TOTP_SECRET must be base32 of at least 16 random bytes (use: openssl rand 20 | base32)")
	}
	c.TOTPKey = key
	return c, nil
}

func newApp(cfg Config, store *Store) (*App, error) {
	web, err := fs.Sub(embedded, "web")
	if err != nil {
		return nil, err
	}
	a := &App{cfg: cfg, store: store, limiter: newLimiter(), events: newBroker(), web: web}
	h := sha256.New()
	err = fs.WalkDir(web, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		f, err := web.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()
		io.WriteString(h, p)
		_, err = io.Copy(h, f)
		return err
	})
	if err != nil {
		return nil, err
	}
	a.hash = hex.EncodeToString(h.Sum(nil))[:12]
	for name, dst := range map[string]*string{"index.html": &a.indexHTML, "login.html": &a.loginHTML} {
		b, err := fs.ReadFile(web, name)
		if err != nil {
			return nil, err
		}
		*dst = string(b)
	}
	return a, nil
}

func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, "ok")
	})
	mux.HandleFunc("GET /login", a.loginPage)
	mux.HandleFunc("POST /login", a.login)
	mux.HandleFunc("POST /logout", a.logout)
	mux.HandleFunc("GET /{$}", a.index)
	mux.Handle("GET /static/{v}/", a.static())
	mux.HandleFunc("GET /api/state", a.apiState)
	mux.HandleFunc("GET /api/events", a.apiEvents)
	mux.HandleFunc("POST /api/notes", a.apiCreateNote)
	mux.HandleFunc("PUT /api/notes/{id}", a.apiUpdateNote)
	mux.HandleFunc("DELETE /api/notes/{id}", a.apiDeleteNote)
	mux.HandleFunc("PUT /api/projects", a.apiProjects)
	mux.HandleFunc("PUT /api/prefs", a.apiPrefs)
	return securityHeaders(logRequests(a.requireAuth(mux)))
}

func (a *App) index(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	strings.NewReplacer("{{V}}", a.hash, "{{VERSION}}", html.EscapeString(version)).
		WriteString(w, a.indexHTML)
}

// static serves web/ under /static/{hash}/. The hash changes with any file, so
// assets can be cached forever. Any hash is accepted, so old pages still work.
func (a *App) static() http.Handler {
	files := http.FileServerFS(a.web)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rest := strings.TrimPrefix(r.URL.Path, "/static/"+r.PathValue("v"))
		if rest == "" || strings.HasSuffix(rest, "/") || strings.HasSuffix(rest, ".html") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		if a.serveGzip(w, r, strings.TrimPrefix(rest, "/")) {
			return
		}
		r2 := r.Clone(r.Context())
		r2.URL.Path = rest
		files.ServeHTTP(w, r2)
	})
}

// serveGzip serves name from name.gz when only the compressed file is embedded
// (the Docker build gzips web/vendor to keep the image small).
func (a *App) serveGzip(w http.ResponseWriter, r *http.Request, name string) bool {
	if _, err := fs.Stat(a.web, name); err == nil {
		return false
	}
	data, err := fs.ReadFile(a.web, name+".gz")
	if err != nil {
		return false
	}
	ct := mime.TypeByExtension(path.Ext(name))
	if ct == "" {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Vary", "Accept-Encoding")
	if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		w.Write(data)
		return true
	}
	zr, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		http.Error(w, "corrupt asset", http.StatusInternalServerError)
		return true
	}
	io.Copy(w, zr)
	return true
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(c int) { s.status = c; s.ResponseWriter.WriteHeader(c) }

// Unwrap lets http.ResponseController reach Flush and deadlines (needed by /api/events).
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/static/") || r.URL.Path == "/healthz" {
			next.ServeHTTP(w, r)
			return
		}
		t := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(sw, r)
		logf("%s %s %d %s", r.Method, r.URL.Path, sw.status, time.Since(t).Round(time.Millisecond))
	})
}

func runHealthcheck(addr string) int {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		port = "8080"
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	c := http.Client{Timeout: 3 * time.Second}
	res, err := c.Get("http://" + net.JoinHostPort(host, port) + "/healthz")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}
