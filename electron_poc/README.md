# CosyVoice Electron Packaging PoC

这个目录提供 `desktop_runtime/specs/002-electron-packaging/spec.md` 对应的最小 Electron Forge PoC。

目标：

- 在 Electron 主进程内定位 runtime bundle
- 在首次使用时将 bundle 解包到 `userData`
- 以子进程方式启动 `run_worker`
- 通过 stdio JSON Line 协议发送 `ping` 与 `infer_zero_shot`
- 在打包产物里验证 runtime bundle 是否进入 `resources/cosyvoice-runtime/`

## 初始化方式

本 PoC 通过 Electron Forge 初始化：

```bash
npx create-electron-app@latest electron_poc --template=vite-typescript --skip-git
```

## 目录说明

- `src/main.ts`
  Electron 主进程入口，注册 IPC，并创建主窗口。
- `src/runtime/runtime-manager.ts`
  运行时 bundle 定位、解包、worker 生命周期管理、日志与输出目录策略。
- `src/preload.ts`
  将安全的 IPC API 暴露给渲染进程。
- `src/renderer.ts`
  极简页面，触发 `ping`、`infer_zero_shot`、模型目录选择和输出定位。
- `forge.config.ts`
  Forge 配置。打包前会把最新 runtime bundle 复制到 `.runtime-resources/cosyvoice-runtime/`，再通过 `extraResource` 打进应用资源目录。

## 运行前准备

先确保存在可用 runtime bundle：

```bash
cd /Users/siyuan.li/Workspace/github/CosyVoice
PATH="/Users/siyuan.li/miniconda3/envs/desktop-runtime-test/bin:$PATH" \
  ./desktop_runtime/pack_runtime.sh --env-name desktop-runtime-test --skip-install
```

如果你已经把 `conda-pack` 安装在当前 shell 的 `PATH` 中，可以直接运行：

```bash
./desktop_runtime/pack_runtime.sh --env-name desktop-runtime-test --skip-install
```

生成后的 bundle 默认位于：

- `/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/dist/cosyvoice-desktop-runtime-*.tar.gz`

## 开发态启动

```bash
cd /Users/siyuan.li/Workspace/github/CosyVoice/electron_poc
npm start
```

开发态下，PoC 会从以下目录寻找最新 bundle：

- `/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/dist/`

如果 bundle 不存在，界面会保留结构化错误，并提示先运行 `pack_runtime.sh`。

## 打包

```bash
cd /Users/siyuan.li/Workspace/github/CosyVoice/electron_poc
npm run package
```

打包前，Forge 会执行：

1. 从 `desktop_runtime/dist/` 选择最近生成的 `*.tar.gz`
2. 复制到 `electron_poc/.runtime-resources/cosyvoice-runtime/`
3. 通过 `packagerConfig.extraResource` 将其写入应用资源目录

打包后的 bundle 目标位置：

- `resources/cosyvoice-runtime/cosyvoice-desktop-runtime-<platform>-<timestamp>.tar.gz`

## 运行时布局

PoC 当前使用以下布局：

- Bundle：
  - 开发态：`desktop_runtime/dist/*.tar.gz`
  - 打包态：`process.resourcesPath/cosyvoice-runtime/*.tar.gz`
- 解包目录：
  - `app.getPath('userData')/cosyvoice-runtime/<bundle-stem>/`
- 生成的 wrapper：
  - `<runtime-root>/bin/run_worker`
  - `<runtime-root>/bin/run_once`
  - `<runtime-root>/bin/healthcheck`
- 输出目录：
  - `app.getPath('userData')/outputs/`
- worker 日志：
  - `app.getPath('userData')/logs/cosyvoice-runtime-worker.log`

## 协议说明

当前主进程通过 stdio 与 Python worker 通信，协议复用 `desktop_runtime` 现有 JSON Line 格式：

- `ping`
- `load_model`
- `infer_zero_shot`
- `shutdown`

渲染进程不直接接触 Python 进程，只通过 preload 暴露的 IPC API 调用主进程。

## 已知限制

- 当前解包逻辑在 Electron 主进程中等价复刻了 `unpack_runtime.sh`，依赖系统 `tar`
- 首个验证平台按当前开发平台执行，尚未扩展到 Windows
- 模型目录仍然由外部选择，不随 Electron 应用一起分发
- `wetext` 的首次资源获取问题仍然保留，尚未在本阶段清理
