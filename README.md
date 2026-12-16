# NoteIt

A private notes app and project board in one Go binary. Write code or Markdown on your laptop, and it's on your phone before you've lifted your finger.

[![CI](https://github.com/duyht1104/NoteIt/actions/workflows/ci.yml/badge.svg)](https://github.com/duyht1104/NoteIt/actions/workflows/ci.yml)
![Go](https://img.shields.io/badge/go-1.24%2B-00ADD8?logo=go&logoColor=white)
![Dependencies](https://img.shields.io/badge/go%20dependencies-0-brightgreen)
![node_modules](https://img.shields.io/badge/node__modules-0%20MB-brightgreen?logo=npm)
![Docker image](https://img.shields.io/badge/docker%20image-17%20MB-2496ED?logo=docker&logoColor=white)
![Editor](https://img.shields.io/badge/editor-Ace%201.45-6E6E73)
![Diagrams](https://img.shields.io/badge/diagrams-Mermaid%2012-FF3670?logo=mermaid&logoColor=white)
![Math](https://img.shields.io/badge/math-KaTeX%200.19-6E6E73)
![Deploy](https://img.shields.io/badge/deploy-Cloudflare%20Tunnel-F38020?logo=cloudflare&logoColor=white)
![2FA](https://img.shields.io/badge/2FA-TOTP-6E6E73)
![Animations](https://img.shields.io/badge/UI%20animations-0-lightgrey)

<p align="center"><img src="docs/demo.svg" alt="A note typed and a task moved on the desktop both show up on the phone about 0.2 seconds later" width="900"></p>

NoteIt is for you and maybe a couple of people you trust. Every account is configured in `.env` and gets its own private notes; there's no sign-up page or billing tab. The UI calls itself **Klout Notes**.

- **Notes that understand code.** Ace editor with about 200 languages picked from the file name (`main.go`, `Dockerfile`, `Ideas.md`), live autocomplete, Go snippets, and error markers for things that are actually broken.
- **Markdown with a live preview.** Tables, task lists you can tick, highlighted code blocks, Mermaid diagrams and LaTeX math (`$…$` inline, `$$…$$` display, via KaTeX). Raw HTML is shown as text, never run.
- **A project board that isn't Jira.** One column per project with To Do, In Progress and Done, plus linked notes and a scratch memo. Drag cards around, and undo any delete.
- **Images.** Paste a screenshot (Ctrl+V) or drop an image into a note; it's uploaded and linked as Markdown. Click an image or diagram in the preview to open it full screen, where you can zoom, pan and copy it.
- **Bring your own files.** Upload text files, or drop them anywhere (onto a project column to link them there). Binary files are refused.
- **Live sync.** Every open device gets each keystroke in about 200 ms. If two devices edit the same note at once, both edits are merged.
- **Locked down.** Password plus a 6-digit authenticator code. Nothing is public except the login page, and no inbound port is opened.

## Contents

- [How it works](#how-it-works)
- [Prerequisites](#prerequisites)
- [Run it locally](#run-it-locally)
- [Deploy with Docker and Cloudflare Tunnel](#deploy-with-docker-and-cloudflare-tunnel)
- [Configuration](#configuration)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Development](#development)
- [Running without Docker (Ubuntu + systemd)](#running-without-docker-ubuntu--systemd)
- [Security notes](#security-notes)
- [Troubleshooting](#troubleshooting)

## How it works

```
 laptop ─┐                                      ┌─ db.json (atomic writes)
 phone  ─┼─ HTTPS ─ Cloudflare ─ tunnel ─ Go app ┤
 tablet ─┘   ▲                                  └─ backups/db-YYYYMMDD.json (last 14)
             └──── live updates (Server-Sent Events) ────┘
```

- **Backend:** Go, standard library only. It serves the UI with `go:embed`, stores everything in one JSON file, and pushes changes to every open tab over Server-Sent Events.
- **Frontend:** plain HTML, CSS and JavaScript. No framework and no build step. Ace and Mermaid are vendored at pinned versions, and Mermaid only loads when a note contains a diagram.
- **Sync:** each save sends only the edit, not the whole note. Every note has a revision number, so a save based on an old revision is rejected; the client merges in the newer text and tries again. Two devices typing in the same note don't silently overwrite each other. The board and settings are last-write-wins.
- **Network:** `cloudflared` dials out to Cloudflare, so your router opens nothing and Cloudflare handles TLS.

## Prerequisites

| You need | For | Notes |
|---|---|---|
| [Go](https://go.dev/dl/) 1.24+ | running locally, tests | Not needed for the Docker deploy |
| [Docker](https://docs.docker.com/get-docker/) with Compose v2 | deploying | Docker Desktop is fine on Windows and macOS |
| A domain on [Cloudflare](https://dash.cloudflare.com/) | public HTTPS access | The free plan works |
| An authenticator app | signing in | Google Authenticator, Microsoft Authenticator, 1Password, Aegis… |
| `bash`, `openssl`, `curl` | `deploy.sh` | Git Bash works on Windows |

## Run it locally

1. **Clone it.**

   ```sh
   git clone https://github.com/duyht1104/NoteIt.git
   cd NoteIt
   ```

2. **Make a TOTP secret** and add it to your authenticator app. Type the key in manually, or turn it into a QR code with `qrencode`.

   ```sh
   export APP_TOTP_SECRET=$(openssl rand 20 | base32 | tr -d '=')
   echo "otpauth://totp/NoteIt?secret=$APP_TOTP_SECRET&issuer=NoteIt" | qrencode -t ansiutf8   # optional
   ```

3. **Start the server.** `COOKIE_SECURE=false` lets the session cookie work over plain `http://localhost`.

   ```sh
   APP_USERNAME=you@example.com APP_PASSWORD='pick-something-long' \
   APP_SECRET=$(openssl rand -hex 32) COOKIE_SECURE=false \
   go run .
   ```

4. **Open <http://localhost:8080>** and sign in with your username, password and the current 6-digit code. Your data goes to `./data/db.json`.

## Deploy with Docker and Cloudflare Tunnel

1. **Create the tunnel.** In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**, name it, and copy the token. Under **Public hostnames**, add `notes.example.com` → `http://app:8080`. Cloudflare creates the DNS record for you.

2. **Fill in `.env`.**

   ```sh
   cp .env.example .env
   ```

   Set `APP_USERNAME`, `APP_PASSWORD`, `CF_TUNNEL_TOKEN` and `PUBLIC_URL`. Leave `APP_SECRET` and `APP_TOTP_SECRET` empty and the next step generates them.

3. **Deploy.**

   ```sh
   ./deploy.sh
   ```

   The script generates the missing secrets and prints an `otpauth://` link for your authenticator app. It then builds the image, starts the app and the tunnel, waits for the health check, and checks `PUBLIC_URL/healthz` from the outside.

4. **Update later** by pulling and running `./deploy.sh` again. Your data lives in the `notes-data` volume and isn't touched.

The `app` container runs as a non-root user on distroless with no shell. It publishes `8080` on `127.0.0.1` only, for local debugging. Backups are written to `/data/backups` inside the volume.

## Configuration

Everything is set through environment variables, normally in `.env`. The app refuses to start if a required one is missing.

| Variable | Required | Default | What it does |
|---|---|---|---|
| `APP_USERNAME` | yes | | Login name, case-insensitive. Never shown in the UI. |
| `APP_PASSWORD` | yes | | Login password. |
| `APP_TOTP_SECRET` | yes | | Base32 authenticator secret, at least 16 bytes. Changing it means re-adding it to your authenticator app. |
| `APP_USERNAME_2` … `_9`, `APP_PASSWORD_2` …, `APP_TOTP_SECRET_2` … | | | Extra accounts. Each has its own notes, board and settings in `DATA_DIR/users/N` and can't see anyone else's. |
| `APP_SECRET` | yes | | Signs the session cookie, at least 32 characters. Changing it signs out every device. |
| `DATA_DIR` | | `./data` (`/data` in Docker) | Where `db.json` and `backups/` live. |
| `ADDR` | | `:8080` | Listen address. |
| `COOKIE_SECURE` | | `true` | Set `false` only for plain-HTTP testing. |
| `CF_TUNNEL_TOKEN` | for deploy | | Token for the `tunnel` service in `compose.yaml`. |
| `PUBLIC_URL` | | | Used by `deploy.sh` for the final check from the outside. |

## Keyboard shortcuts

| Keys | Does |
|---|---|
| `Ctrl+K` | Search notes, projects and commands |
| `Alt+1` / `Alt+2` | Notes / Projects |
| `Alt+N` | New note |
| `Ctrl+F` | Find and replace |
| `Ctrl+Space` | Autocomplete |
| `Ctrl+/` | Toggle comment |
| `Alt+Z` | Wrap lines |
| `Alt+W` | Full-width Markdown preview |
| `Ctrl+S` | Save now (it autosaves anyway) |
| `Esc` | Close whatever is open |

None of these clash with shortcuts Edge or Chrome keep for themselves on Windows.

## Development

```sh
go vet ./...
go test ./...       # store, auth, TOTP, rate limit, sync conflicts, event stream
```

```
main.go      config, routes, static files, graceful shutdown, -healthcheck
auth.go      login, TOTP, signed session cookie, rate limit
store.go     JSON store: revisions, patches, atomic writes, daily backups
api.go       JSON API + Server-Sent Events broker
web/         index.html, login.html, app.css, app.js (+ vendored Ace and Mermaid)
design/      the original UI prototype (not served)
```

The HTTP API is small:

| Method and path | Purpose |
|---|---|
| `GET /api/state` | All notes, projects and settings |
| `POST /api/notes` | Create a note (uploads use this too) |
| `PUT /api/notes/{id}` | Update a note with a `patch` and `baseRev`. A stale base gets `409` and the current note. |
| `DELETE /api/notes/{id}` | Delete a note |
| `PUT /api/projects` | Replace the board |
| `PUT /api/prefs` | Replace settings |
| `PUT /api/password` | Change the signed-in account's password |
| `GET /api/events` | Live change stream (Server-Sent Events) |
| `POST /api/images` | Upload a PNG, JPEG, GIF or WebP (max 10 MB); returns `/img/<name>` |
| `GET /img/{name}` | An image of the signed-in account |

CI runs `gofmt`, `go vet`, the tests with `-race`, and a Docker build that fails if the image grows past 25 MB.

## Running without Docker (Ubuntu + systemd)

Copy the env file to the server first, and keep it private:

```sh
sudo cp .env /etc/noteit.env && sudo chmod 600 /etc/noteit.env
```

Then build the binary and install the service. `DATA_DIR` and `ADDR` are set in the unit file:

```sh
CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /usr/local/bin/noteit .
sudo tee /etc/systemd/system/noteit.service >/dev/null <<'EOF'
[Unit]
Description=NoteIt
After=network-online.target
[Service]
ExecStart=/usr/local/bin/noteit
EnvironmentFile=/etc/noteit.env
Environment=DATA_DIR=/var/lib/noteit ADDR=127.0.0.1:8080
DynamicUser=yes
StateDirectory=noteit
Restart=on-failure
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now noteit
sudo cloudflared service install <CF_TUNNEL_TOKEN>   # then point the hostname at http://127.0.0.1:8080
```

## Security notes

- **Login:** username, password and TOTP are compared in constant time. Each code works once. Five failed attempts in 10 minutes lock that IP out for 10 minutes.
- **Changing passwords:** use **Change password** on the login page (needs the current password and a code) or in Settings. The new password is stored as a salted PBKDF2-SHA256 hash in `auth.json` in that account's data folder; it takes precedence over the `.env` password and signs out every other device. **Forgot it?** Delete that account's `auth.json` (`/data/auth.json` for account 1, `/data/users/N/auth.json` for the others) and the `.env` password works again.
- **Sessions:** an HMAC-signed cookie that lasts 400 days (Brave caps it at 180) and renews itself daily, so you stay signed in as long as you use it. It's `HttpOnly`, `Secure` and `SameSite=Lax`. There's no server-side session store; rotate `APP_SECRET` to sign out every device.
- **Headers:** a strict Content Security Policy (no inline scripts, no third-party origins), `nosniff`, `frame-ancestors 'none'`, and `Referrer-Policy: same-origin`.
- **Rate-limit IP:** taken from Cloudflare's `CF-Connecting-IP` header. Keep port 8080 off the public internet, or anyone could fake that header.
- **Credentials:** they never reach the browser. A test checks every page, asset and API response for them.
- **Extra layer:** you can put [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/) in front if you want one more lock on the door.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| "Incorrect username, password or code" with the right code | Your clock is off. The server accepts ±30 s, so sync the time on your phone or server. |
| `429` on the login page | Five wrong tries. Wait 10 minutes. |
| Signed out on every device | `APP_SECRET` changed. |
| Status bar says "Offline — retrying" | The server or tunnel is down. Your edits wait in the browser and are sent when it's back. |
| Container keeps restarting | A required variable is missing. `docker compose logs app` names it. |
| `deploy.sh` stops at the tunnel check | Check `CF_TUNNEL_TOKEN` and the public hostname in Cloudflare (`http://app:8080`). |

## License

No license file yet, so all rights are reserved by default. Add one if you open-source it.
