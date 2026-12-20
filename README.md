<p align="center">
  <img src="assets/termdock-banner.png" alt="TermDock Banner" width="900" />
</p>

<p align="center">
  <a href="README_EN.md">English</a> · <b>简体中文</b>
</p>

# TermDock

基于 **Wails v3 + Go + React + TypeScript + Tailwind CSS + xterm.js** 构建的 Windows 桌面端一体化远程运维客户端。把 SSH 终端、MobaXterm 风格多终端群发、Windows / Ubuntu 远程桌面、SFTP / FTP 文件传输、服务器监控、Docker 与 GNU Screen 管理集中在同一个窗口里。

## 界面预览

<p align="center">
  <img src="assets/termdock-zh.png" alt="TermDock 中文界面" width="900" />
</p>

---

## 功能特性

### 🔌 连接管理
- 支持 **SSH、RDP（远程桌面）、VNC（内置交互桌面）、FTP、FTPS（显式 TLS）** 五种协议。
- 分组、关键词搜索、协议分类筛选（全部 / SSH / RDP / VNC / FTP），双击连接或点击即可建立会话。
- 密码认证或私钥 + passphrase 认证；RDP / VNC 可配置目标系统（Windows / Ubuntu / Linux）、分辨率、全屏、音频/磁盘重定向、管理会话等。
- 可为远程桌面配置 **SSH 跳板机 / 隧道**（独立主机、端口、用户名、密码或私钥），凭据同样加密存储。

### 💻 SSH 交互终端
- xterm.js + FitAddon + WebLinksAddon，PTY 窗口自适应、多标签并行会话、25 秒心跳保活。
- 内置快捷命令：系统负载、磁盘空间、Docker 状态、监听端口、清屏。
- **一键复制终端**：标签页右键菜单、悬浮图标或顶部按钮均可复用当前会话凭据，在紧邻位置打开全新的独立 PTY 标签（自动编号 `#2`、`#3`）；原会话断开时回退到保存的连接配置。
- 标签页右键菜单支持关闭其他标签，同名连接自动编号显示。

### 📡 多终端群发与分屏（MultiExec）
- **实时键盘同步**：开启后在任意勾选的终端中键入或粘贴，输入会并发广播到所有目标终端。
- **批量命令群发**：支持单行命令（↑/↓ 回溯历史，最多 30 条）与多行脚本（`Ctrl+Enter` 发送），可自动追加回车；一键 **全选 / 仅同主机 / 清空** 目标。
- 支持向所有目标广播 `Ctrl+C` 中断与 `clear` 清屏，返回每个终端的写入结果。
- **多终端同屏**：单标签 / 双列并排 / 多宫格三种布局无损切换，不重建 xterm 实例，保留滚动历史并自动同步各分屏 PTY 尺寸。

### 🖥️ Windows / Ubuntu 远程桌面
- **Windows 原生高清 RDP**：通过 `mstsc.exe` 启动，自动用 `cmdkey` 注入凭据，支持自定义分辨率、动态分辨率、音频与本地磁盘重定向、管理员会话。
- **内置交互式 VNC**：纯 Go 实现 RFC 6143（RFB 3.3 / 3.7 / 3.8），支持 Raw / CopyRect / Zlib 增量编码与 JPEG 画面补丁；在应用标签页内直接渲染画布，支持鼠标指针、X11 按键（含 `Ctrl+Alt+Del` / `Win` / `Alt+Tab` 组合键）、远程剪贴板双向同步、只读模式、自适应缩放、全屏与画质（35–95）动态调节。
- **SSH 加密隧道直连**：基于当前活跃 SSH 会话或保存的跳板机，在本地 `127.0.0.1` 随机端口转发到远程 `3389` / `5900` 等服务，无需在服务器防火墙开放桌面端口。
- **Ubuntu / Linux 一键部署**：在 SSH 会话的「远程桌面」子页签自动探测系统、桌面环境、xrdp 与 VNC 显示（5900–5919），可一键安装并启动 `XFCE4 + TigerVNC` 或 `XFCE4 + XRDP`（支持 `apt-get` / `dnf` / `yum`）。

### 📁 文件传输
- 本地 Windows 磁盘与远程 SFTP / FTP / FTPS 目录双栏浏览，支持路径跳转、新建目录、重命名、递归删除。
- 批量上传 / 下载文件与文件夹，底部实时展示任务进度、速度与状态。

### 📊 服务器监控与容器管理
- **无 Agent 监控**：通过独立 SSH 通道采集 Linux CPU（双采样实时占用率）、内存 / Swap、平均负载、运行时间、磁盘分区与网卡流量。
- **Docker 管理**：查看远程 Docker 版本、容器实时 CPU / 内存占用和镜像列表；启动 / 停止 / 重启 / 暂停 / 恢复 / 删除容器，查看容器日志。
- **GNU Screen 管理**：自动检测远程 Screen（未安装时识别 `apt` / `dnf` / `yum` / `apk` / `pacman` / `zypper` 并安装），可视化管理会话与 Attached 子窗口，支持新建、进入、分离、发送命令、删除与清理失效会话。

### 📦 数据迁移
- 连接配置一键导入 / 导出 JSON（合并或替换模式），数据与缓存目录可自定义并迁移。

---

## 技术栈

| 层次 | 技术 |
| --- | --- |
| 桌面框架 | Wails v3.0.0（Go + WebView2） |
| 后端 | Go 1.26+，`golang.org/x/crypto`、`github.com/pkg/sftp`、`github.com/jlaffaye/ftp`、`github.com/google/uuid` |
| 前端 | React 18 + TypeScript + Vite 6 + Tailwind CSS 3 + lucide-react |
| 终端与桌面 | @xterm/xterm（FitAddon / WebLinksAddon）、原生 `mstsc.exe`、纯 Go RFB/VNC 客户端 |
| 通信 | Wails Service 调用 + `ssh:output` / `transfer:progress` / `desktop:frame` 等事件 |

---

## 快速开始

### 前置要求

- [Go 1.26+](https://go.dev/dl/)（`go.mod` 要求 `go 1.26.0`）
- [Node.js 18+](https://nodejs.org/)
- Wails v3 CLI（仅 `wails3 dev` / `wails3 task` 需要）：

  ```powershell
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0
  ```

### 开发模式（热重载）

```powershell
# 首次运行先安装前端依赖
cd frontend
npm install
cd ..

go mod tidy
wails3 dev
```

`wails3 dev` 会启动 Vite 开发服务器（`http://localhost:9245`）并编译运行 Go 桌面应用。也可单独启动前端：`cd frontend && npm run dev`（等价于 `pnpm run dev`）。

### 构建发布版

任选一种方式：

```powershell
# 方式 1：一键脚本
.\build-windows.bat        # 或 .\build-windows.ps1

# 方式 2：Wails 任务
wails3 task windows:package
```

产物位于 `bin\TermDock.exe`。可执行文件图标、任务栏图标与窗口图标均由 `build/appicon.png` 生成的资源提供。

---

## 使用说明

1. 点击左侧 **新建**，选择协议（SSH / RDP / VNC / FTP / FTPS），填写主机、端口、用户名与认证信息；远程桌面可指定目标系统、分辨率与 SSH 隧道。
2. 在连接列表中双击条目或点击 **连接 / 打开桌面** 建立会话。
3. SSH 会话可在子导航切换：SSH 终端 / Screen 窗口 / 远程桌面 (Win/Ubuntu) / SFTP 文件传输 / 服务器监控 / Docker 容器。
4. 打开多个 SSH 标签后，点击 **多终端群发** 勾选目标终端，再开启实时键盘同步或从群发栏批量发送命令；点击 **多终端分屏** 可并排查看。
5. 左侧底部可快速 **导入 / 导出** 连接配置，或在 **设置** 中切换数据与缓存目录。

### 数据存储与安全

- 默认目录：`%APPDATA%\TermDock\`，包含 `connections.json`、`settings.json` 与 `cache\`。
- 密码、私钥 passphrase 与 SSH 隧道密码通过 **AES-256-GCM** 加密写入 `connections.json`；密钥由本机主机名、用户名与固定 salt 派生，仅在本机可解密。
- 导出的 JSON 文件包含**明文凭据**（用于跨机器迁移），请妥善保管并及时删除临时文件。
- 应用不上传连接信息到云端；监控、Docker 与远程桌面数据均通过当前 SSH 会话或 SSH 隧道获取。

---

## 项目结构

```text
.
├── main.go                     # Wails 入口：服务注册、窗口与图标配置
├── service_*.go                # 暴露给前端的 Go 服务（连接 / SSH / 文件 / 监控 / Docker / Screen / 桌面）
├── internal/
│   ├── desktop/                # RDP / VNC / SSH 隧道 / 远程桌面探测与部署
│   ├── sshclient/              # SSH 会话、克隆、广播、心跳
│   ├── filetransfer/           # 本地与 SFTP / FTP / FTPS 文件管理
│   ├── monitor/ docker/ screen/ storage/ models/
├── build/
│   ├── appicon.png             # 512×512 LOGO 位图源
│   ├── logo.svg / banner.svg   # LOGO 与横幅矢量源
│   ├── config.yml              # Wails 应用配置（版本 1.1.0）
│   └── windows/                # ICO、manifest、版本信息
├── frontend/
│   ├── index.html
│   ├── public/                 # favicon.svg / favicon.ico / favicon-32.png
│   └── src/
│       ├── App.tsx             # 主界面、会话标签、MultiExec 与分屏
│       ├── components/         # 侧边栏、连接弹窗、终端、桌面、文件管理、监控、Docker、Screen 等
│       ├── api/                # 前端 ↔ Wails 桥接与事件订阅
│       ├── types/              # Go ↔ TypeScript 共享类型
│       └── utils/              # X11 keysym 等工具
├── wails_windows_amd64.syso    # 编译期注入 exe 的图标与版本资源
└── assets/                     # README 图片资源
```

---

## 许可证

本项目基于 **MIT License** 开源，可自由使用、修改与再分发。详见 [LICENSE](LICENSE)。

---

<p align="center">Built with ❤️ using Wails v3 & Go.</p>
