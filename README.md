<p align="center">
  <img src="assets/termdock-banner.png" alt="TermDock Banner" width="900" />
</p>

<p align="center">
  <a href="README_EN.md">English</a> · <b>简体中文</b>
</p>

# TermDock

一个基于 **Wails v3 + Go + React + TypeScript + Tailwind CSS + xterm.js** 构建的 Windows 桌面端服务器运维工具。把 SSH 终端、SFTP / FTP 文件传输、服务器资源监控、Docker 容器管理和 GNU Screen 会话管理集中在同一个窗口里，无需在服务器安装任何 Agent。

> ⚠️ 目前仅面向 **Windows 10 / 11（x64）**，依赖 WebView2 运行时（Windows 11 与新版 Windows 10 通常已内置）。

---

## 功能特性

| 模块 | 说明 |
| --- | --- |
| 🔌 连接管理 | SSH / FTP / FTPS（显式 TLS）；分组、搜索、协议筛选；密码或私钥 + passphrase 认证；连接配置使用 AES-256-GCM 加密保存在本地 |
| 💻 SSH 终端 | 基于 xterm.js + FitAddon + WebLinksAddon；PTY 窗口自适应、多标签并行会话、心跳保活、快捷命令栏 |
| 📁 文件传输 | SFTP / FTP / FTPS 统一文件视图；目录浏览、路径跳转、新建目录、重命名、递归删除；本地 ↔ 远程拖拽上传下载；双栏进度与速率显示 |
| 📊 服务器监控 | 独立 SSH 通道采集 CPU（双采样实时占用率）、内存 / Swap、平均负载、运行时间、磁盘分区、网卡流量；**无需在服务器安装 Agent** |
| 🐳 Docker 管理 | 查看远程 Docker 版本、容器实时 CPU / 内存占用与镜像列表；一键启动 / 停止 / 重启 / 删除容器；查看容器日志 |
| 🖥️ Screen 窗口 | 自动检测远程 GNU Screen（未安装时识别 `apt` / `dnf` / `yum` / `apk` / `pacman` / `zypper` 并安装）；可视化管理窗口与 Attached 会话；新建、进入、分离、发送命令、删除、清理失效会话 |
| 📦 数据迁移 | 连接配置一键导入 / 导出 JSON（支持合并或替换）；数据与缓存目录可自定义并迁移 |

---

## 技术栈

- **桌面框架**：[Wails v3.0.0](https://wails.io/)
- **后端**：Go 1.26+（`golang.org/x/crypto`、`github.com/pkg/sftp`、`github.com/jlaffaye/ftp`、`github.com/google/uuid`）
- **前端**：React 18 + TypeScript + Vite 6 + Tailwind CSS 3 + lucide-react
- **终端**：@xterm/xterm + FitAddon + WebLinksAddon

---

## 快速开始

### 环境要求

- [Go 1.26+](https://go.dev/dl/)
- [Node.js 18+](https://nodejs.org/)
- Wails v3 CLI：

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

`wails3 dev` 会启动 Vite 开发服务器（`http://localhost:9245`）并编译运行 Go 桌面应用。也可以单独启动前端：`cd frontend && npm run dev`（等价于 `pnpm run dev`）。

### 构建发布版

任选一种方式：

```powershell
# 方式 1：一键脚本
.\build-windows.bat        # 或 .\build-windows.ps1

# 方式 2：Wails 任务
wails3 task windows:package
```

产物位于 `bin\TermDock.exe`。Windows 可执行文件图标、任务栏图标与窗口图标均使用 `build/appicon.png` 生成的资源。

---

## 使用说明

1. 点击左侧 **新建** 添加连接，填写主机、端口、用户名与认证方式，可按需分组。
2. 在连接列表中双击条目或点击 **连接** 建立会话。
3. SSH 会话可在顶部子导航切换：SSH 终端 / Screen 窗口 / SFTP 文件传输 / 服务器监控 / Docker 容器。
4. FTP / FTPS 连接直接进入文件传输视图。
5. 左侧底部可快速 **导入 / 导出** 连接配置，或在 **设置** 中切换数据与缓存目录。

### 数据存储与安全

- 默认目录：`%APPDATA%\TermDock\`，包含 `connections.json`、`settings.json` 与 `cache\`。
- 密码和私钥 passphrase 通过 **AES-256-GCM** 加密写入 `connections.json`，密钥由本机主机名、用户名与固定 salt 派生，仅在本机可解密。
- 导出的 JSON 文件包含**明文凭据**（用于跨机器迁移），请妥善保管并及时删除临时文件。
- 应用不上传任何连接信息到云端；监控与 Docker 数据通过当前 SSH 会话获取。

---

## 项目结构

```text
.
├── main.go                  # Wails 应用入口、服务注册、窗口与图标配置
├── service_*.go             # 暴露给前端的 Go 服务（连接 / SSH / 文件 / 监控 / Docker / Screen）
├── internal/                # 具体实现：sshclient、filetransfer、monitor、docker、screen、storage
├── build/
│   ├── appicon.png          # LOGO 位图源（512×512），用于生成各类图标
│   ├── logo.svg             # LOGO 矢量源
│   ├── banner.svg           # README 横幅矢量源
│   ├── config.yml           # Wails 应用与构建配置
│   └── windows/             # ico、manifest、版本信息
├── frontend/
│   ├── index.html
│   ├── public/              # favicon.svg / favicon.ico / favicon-32.png
│   └── src/
│       ├── App.tsx          # 主界面与会话 Tab
│       ├── components/      # 侧边栏、连接弹窗、终端、文件管理、监控、Docker、Screen 等
│       ├── api/             # 前端与 Wails 后端的桥接层
│       └── types/           # Go ↔ TypeScript 共享类型
├── wails_windows_amd64.syso # 编译期注入 exe 的图标与版本资源
└── assets/                  # README 图片资源
```

### 更新 LOGO 后重新生成图标

```powershell
# 1. 修改 build/logo.svg 并重新导出 build/appicon.png（512×512 PNG）
# 2. 生成 Windows 图标（跳过多余的 macOS 输出）
wails3 generate icons -input build/appicon.png -windowsfilename build/windows/icon.ico -macfilename "" -sizes 16,32,48,64,128,256

# 3. 重新生成 exe 资源
wails3 generate syso -arch amd64 -icon build/windows/icon.ico -manifest build/windows/wails.exe.manifest -info build/windows/info.json -out ./wails_windows_amd64.syso

# 4. 同步前端 favicon
Copy-Item build\windows\icon.ico frontend\public\favicon.ico
Copy-Item build\logo.svg frontend\public\favicon.svg
```

`main.go` 通过 `//go:embed build/appicon.png` 把 PNG 注入应用配置，保证开发模式下窗口与任务栏图标同样生效。

---

## 路线图

- [ ] macOS / Linux 平台适配
- [ ] 更多主题与快捷键自定义
- [ ] 会话脚本与批量运维操作

## 贡献

欢迎提交 Issue 与 Pull Request。提交代码前请确保：

```powershell
cd frontend && npm run build   # tsc --noEmit && vite build
cd .. && go build ./...
```

## 许可证

本项目暂未指定开源许可证，如需使用或再分发请先联系项目维护者。

---

<p align="center">Built with ❤️ using Wails v3 & Go.</p>
