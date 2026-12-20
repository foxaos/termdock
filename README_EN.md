<p align="center">
  <img src="assets/termdock-banner.png" alt="TermDock Banner" width="900" />
</p>

<p align="center">
  <b>English</b> · <a href="README.md">简体中文</a>
</p>

# TermDock

An all-in-one Windows desktop remote-operations client built with **Wails v3 + Go + React + TypeScript + Tailwind CSS + xterm.js**. It brings SSH terminals, MobaXterm-style multi-terminal broadcasting, Windows / Ubuntu remote desktops, SFTP / FTP transfer, server monitoring, Docker and GNU Screen management into a single window.

## Screenshot

<p align="center">
  <img src="assets/termdock-en.png" alt="TermDock English UI" width="900" />
</p>

---

## Features

### 🔌 Connection manager
- Five protocols: **SSH, RDP (remote desktop), VNC (embedded interactive desktop), FTP and FTPS (explicit TLS)**.
- Groups, keyword search and protocol filters (All / SSH / RDP / VNC / FTP); double-click a connection or use the button to open a session.
- Password auth or private key + passphrase; RDP / VNC connections support target OS (Windows / Ubuntu / Linux), resolution, fullscreen, audio / drive redirection and admin session.
- Optional **SSH jump host / tunnel** for remote desktops (separate host, port, username, password or key), with the same encrypted credential storage.

### 💻 SSH terminal
- xterm.js + FitAddon + WebLinksAddon, auto-fitting PTY, parallel multi-tab sessions and 25-second keepalive heartbeats.
- Built-in quick commands: system load, disk space, Docker status, listening ports and clear screen.
- **One-click terminal duplication**: right-click menu, hover icon or toolbar button reuses the active session credentials and opens a brand-new independent PTY tab right next to the source (auto-numbered `#2`, `#3`); falls back to the saved connection when the source session is gone.
- Right-click menu can close other tabs; duplicate connection names are numbered automatically.

### 📡 Multi-exec & split view
- **Live keystroke sync**: once enabled, typing or pasting in any checked terminal is broadcast concurrently to all targets.
- **Batch command broadcast**: single-line commands with ↑/↓ history (up to 30 entries) and multi-line scripts (`Ctrl+Enter` to send), optional auto-Enter; quick **Select all / Same host only / Clear** target helpers.
- Broadcast `Ctrl+C` interrupt and `clear` to all targets, with per-session write results returned.
- **Tiled terminals**: switch losslessly between single tab, two-column and multi-grid layouts without remounting xterm — scrollback is preserved and each pane's PTY size is synced.

### 🖥️ Windows / Ubuntu remote desktop
- **Native Windows RDP**: launches `mstsc.exe`, injects credentials via `cmdkey`, and supports custom / dynamic resolution, audio and local drive redirection, and admin sessions.
- **Embedded interactive VNC**: a pure-Go RFC 6143 (RFB 3.3 / 3.7 / 3.8) client with Raw / CopyRect / Zlib incremental encodings and JPEG frame patches; renders directly in an app tab with mouse, X11 keys (including `Ctrl+Alt+Del`, `Win`, `Alt+Tab`), two-way clipboard sync, view-only mode, fit-to-window, fullscreen and dynamic quality (35–95).
- **SSH-tunneled access**: forwards a local `127.0.0.1` ephemeral port to the remote `3389` / `5900` service through an active SSH session or a saved jump host — no need to expose desktop ports in the server firewall.
- **Ubuntu / Linux one-click setup**: the SSH session's Remote Desktop sub-tab probes the OS, desktop environment, xrdp and VNC displays (5900–5919), then installs and starts `XFCE4 + TigerVNC` or `XFCE4 + XRDP` (`apt-get` / `dnf` / `yum` supported).

### 📁 File transfer
- Dual-pane browsing of the local Windows disk and remote SFTP / FTP / FTPS directories, with path jump, create folder, rename and recursive delete.
- Batch upload / download of files and folders with live progress, speed and status.

### 📊 Monitoring & container management
- **Agent-free monitoring**: CPU (two-sample live usage), memory / swap, load average, uptime, disk partitions and network traffic collected over a separate SSH channel.
- **Docker manager**: remote engine version, live container CPU / memory stats and image list; start / stop / restart / pause / unpause / remove containers and view logs.
- **GNU Screen manager**: detects remote Screen and installs it when missing (`apt` / `dnf` / `yum` / `apk` / `pacman` / `zypper`); visual overview of sessions and attached sub-windows with create, attach, detach, send command, delete and wipe-dead actions.

### 📦 Data portability
- One-click JSON import / export (merge or replace); customizable and migratable data / cache directory.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Desktop | Wails v3.0.0 (Go + WebView2) |
| Backend | Go 1.26+, `golang.org/x/crypto`, `github.com/pkg/sftp`, `github.com/jlaffaye/ftp`, `github.com/google/uuid` |
| Frontend | React 18 + TypeScript + Vite 6 + Tailwind CSS 3 + lucide-react |
| Terminal & desktop | @xterm/xterm (FitAddon / WebLinksAddon), native `mstsc.exe`, pure-Go RFB/VNC client |
| Communication | Wails service calls + `ssh:output` / `transfer:progress` / `desktop:frame` events |

---

## Getting Started

### Prerequisites

- [Go 1.26+](https://go.dev/dl/) (`go.mod` requires `go 1.26.0`)
- [Node.js 18+](https://nodejs.org/)
- Wails v3 CLI (only needed for `wails3 dev` / `wails3 task`):

  ```powershell
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0
  ```

### Development (hot reload)

```powershell
# Install frontend dependencies once
cd frontend
npm install
cd ..

go mod tidy
wails3 dev
```

`wails3 dev` starts the Vite dev server at `http://localhost:9245` and runs the Go desktop app. You can also start the frontend alone with `cd frontend && npm run dev` (equivalent to `pnpm run dev`).

### Production build

Pick either approach:

```powershell
# Option 1: one-click script
.\build-windows.bat        # or .\build-windows.ps1

# Option 2: Wails task
wails3 task windows:package
```

The executable is written to `bin\TermDock.exe`. Its file, taskbar and window icons all come from the resources generated from `build/appicon.png`.

---

## Usage

1. Click **New** in the sidebar, choose a protocol (SSH / RDP / VNC / FTP / FTPS), then fill in host, port, username and credentials; remote desktops can also specify target OS, resolution and SSH tunnel.
2. Double-click a connection (or click **Connect / Open Desktop**) to open a session.
3. For SSH sessions, use the sub-navigation bar to switch between SSH Terminal / Screen / Remote Desktop (Win/Ubuntu) / SFTP / Server Monitor / Docker.
4. After opening multiple SSH tabs, click **MultiExec** to check target terminals, enable live keystroke sync, or broadcast commands from the bar. Use **Split View** to see terminals side by side.
5. Use the sidebar footer to import / export connections or change the data and cache directory in **Settings**.

### Storage & Security

- Default location: `%APPDATA%\TermDock\`, containing `connections.json`, `settings.json` and `cache\`.
- Passwords, private-key passphrases and SSH tunnel passwords are written to `connections.json` encrypted with **AES-256-GCM**. The key is derived from the local hostname, username and a fixed salt, so files can only be decrypted on that machine.
- Exported JSON contains **plaintext credentials** for cross-machine migration. Store it carefully and delete temporary exports when done.
- No connection data is uploaded to any cloud service. Monitoring, Docker and remote desktop data are retrieved through the current SSH session or SSH tunnel.

---

## Project Structure

```text
.
├── main.go                     # Wails entry point: services, window and icon setup
├── service_*.go                # Go services exposed to the frontend
├── internal/
│   ├── desktop/                # RDP / VNC / SSH tunnel / desktop probe & setup
│   ├── sshclient/              # SSH sessions, cloning, broadcast, keepalive
│   ├── filetransfer/           # Local and SFTP / FTP / FTPS file management
│   ├── monitor/ docker/ screen/ storage/ models/
├── build/
│   ├── appicon.png             # 512×512 bitmap logo source
│   ├── logo.svg / banner.svg   # Vector logo and banner sources
│   ├── config.yml              # Wails app config (version 1.1.0)
│   └── windows/                # ICO, manifest and version info
├── frontend/
│   ├── index.html
│   ├── public/                 # favicon.svg / favicon.ico / favicon-32.png
│   └── src/
│       ├── App.tsx             # Main UI, session tabs, MultiExec and split view
│       ├── components/         # Sidebar, connection modal, terminal, desktop, file manager, monitor, Docker, Screen, etc.
│       ├── api/                # Frontend ↔ Wails bridge and event subscriptions
│       ├── types/              # Shared Go ↔ TypeScript types
│       └── utils/              # X11 keysym and other helpers
├── wails_windows_amd64.syso    # Icon and version resource linked into the exe at build time
└── assets/                     # README image assets
```

---

## License

This project is released under the **MIT License**. See [LICENSE](LICENSE) for details.

---

<p align="center">Built with ❤️ using Wails v3 & Go.</p>
