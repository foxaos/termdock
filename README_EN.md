<p align="center">
  <img src="assets/termdock-banner.png" alt="TermDock Banner" width="900" />
</p>

<p align="center">
  <b>English</b> · <a href="README.md">简体中文</a>
</p>

# TermDock

A Windows desktop server operations tool built with **Wails v3 + Go + React + TypeScript + Tailwind CSS + xterm.js**. It brings SSH terminals, SFTP / FTP file transfer, server monitoring, Docker container management and GNU Screen session management into a single window — with no agent required on your servers.

> ⚠️ Currently available for **Windows 10 / 11 (x64)** only. Requires the WebView2 runtime (bundled with Windows 11 and recent Windows 10 builds).

---

## Features

| Module | Description |
| --- | --- |
| 🔌 Connection manager | SSH / FTP / FTPS (explicit TLS); groups, search and protocol filters; password or private key + passphrase auth; connection settings encrypted locally with AES-256-GCM |
| 💻 SSH terminal | xterm.js + FitAddon + WebLinksAddon; auto-fitting PTY, parallel multi-tab sessions, keepalive heartbeats, quick command bar |
| 📁 File transfer | Unified SFTP / FTP / FTPS browser; directory navigation, path jump, create folder, rename, recursive delete; local ↔ remote drag-and-drop transfer with dual-pane progress and speed |
| 📊 Server monitoring | CPU (two-sample live usage), memory / swap, load average, uptime, disk partitions and network traffic collected over a separate SSH channel — **no server-side agent** |
| 🐳 Docker manager | Remote Docker engine version, live container CPU / memory usage and image list; start / stop / restart / remove containers and view logs |
| 🖥️ GNU Screen | Detects remote GNU Screen and installs it when missing (`apt` / `dnf` / `yum` / `apk` / `pacman` / `zypper`); visual overview of sessions and attached sub-windows; create, attach, detach, send commands, delete and wipe dead sessions |
| 📦 Data portability | One-click JSON import / export (merge or replace); customizable data and cache directory with migration |

---

## Tech Stack

- **Desktop**: [Wails v3.0.0](https://wails.io/)
- **Backend**: Go 1.26+ (`golang.org/x/crypto`, `github.com/pkg/sftp`, `github.com/jlaffaye/ftp`, `github.com/google/uuid`)
- **Frontend**: React 18 + TypeScript + Vite 6 + Tailwind CSS 3 + lucide-react
- **Terminal**: @xterm/xterm + FitAddon + WebLinksAddon

---

## Getting Started

### Prerequisites

- [Go 1.26+](https://go.dev/dl/)
- [Node.js 18+](https://nodejs.org/)
- Wails v3 CLI:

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

1. Click **New** in the sidebar to add a connection: host, port, username and auth method; grouping is optional.
2. Double-click a connection (or click **Connect**) to open a session.
3. For SSH sessions, switch between SSH Terminal / Screen / SFTP / Server Monitor / Docker using the sub-navigation bar.
4. FTP / FTPS connections open directly in the file transfer view.
5. Use the sidebar footer to import / export connections or change the data and cache directory in **Settings**.

### Storage & Security

- Default location: `%APPDATA%\TermDock\`, containing `connections.json`, `settings.json` and `cache\`.
- Passwords and private-key passphrases are written to `connections.json` encrypted with **AES-256-GCM**. The key is derived from the local hostname, username and a fixed salt, so files can only be decrypted on that machine.
- Exported JSON contains **plaintext credentials** for cross-machine migration. Store it carefully and delete temporary exports when done.
- No connection data is uploaded to any cloud service. Monitoring and Docker data are retrieved through the current SSH session.

---

## Project Structure

```text
.
├── main.go                  # Wails entry point, services, window and icon setup
├── service_*.go             # Go services exposed to the frontend
├── internal/                # Implementations: sshclient, filetransfer, monitor, docker, screen, storage
├── build/
│   ├── appicon.png          # 512×512 bitmap logo source
│   ├── logo.svg             # Vector logo source
│   ├── banner.svg           # README banner source
│   ├── config.yml           # Wails app/build configuration
│   └── windows/             # ICO, manifest and version info
├── frontend/
│   ├── index.html
│   ├── public/              # favicon.svg / favicon.ico / favicon-32.png
│   └── src/
│       ├── App.tsx          # Main UI and session tabs
│       ├── components/      # Sidebar, connection modal, terminal, file manager, monitor, Docker, Screen, etc.
│       ├── api/             # Frontend ↔ Wails bridge
│       └── types/           # Shared Go ↔ TypeScript types
├── wails_windows_amd64.syso # Icon and version resource linked into the exe at build time
└── assets/                  # README image assets
```

### Regenerating icons after a logo change

```powershell
# 1. Update build/logo.svg and re-export build/appicon.png (512×512 PNG)
# 2. Generate the Windows icon (skip the unnecessary macOS output)
wails3 generate icons -input build/appicon.png -windowsfilename build/windows/icon.ico -macfilename "" -sizes 16,32,48,64,128,256

# 3. Regenerate the exe resource
wails3 generate syso -arch amd64 -icon build/windows/icon.ico -manifest build/windows/wails.exe.manifest -info build/windows/info.json -out ./wails_windows_amd64.syso

# 4. Sync the frontend favicons
Copy-Item build\windows\icon.ico frontend\public\favicon.ico
Copy-Item build\logo.svg frontend\public\favicon.svg
```

`main.go` embeds `build/appicon.png` via `//go:embed`, so the window and taskbar icons also update correctly in development mode.

---

## Roadmap

- [ ] macOS / Linux support
- [ ] Additional themes and configurable shortcuts
- [ ] Session scripts and bulk operations

## Contributing

Issues and pull requests are welcome. Before submitting, please verify:

```powershell
cd frontend && npm run build   # tsc --noEmit && vite build
cd .. && go build ./...
```

## License

No open-source license has been specified yet. Please contact the maintainers before using or redistributing this project.

---

<p align="center">Built with ❤️ using Wails v3 & Go.</p>
