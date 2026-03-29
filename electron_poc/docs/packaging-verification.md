# Packaging Verification

## 日期

- 2026-03-29

## 验证目标

确认 Electron Forge 打包产物中已经包含 `desktop_runtime` 生成的 runtime bundle，并且开发态应用能够正常启动。

## 实际执行命令

在仓库根目录生成 runtime bundle：

```bash
PATH="/Users/siyuan.li/miniconda3/envs/desktop-runtime-test/bin:$PATH" \
  ./desktop_runtime/pack_runtime.sh --env-name desktop-runtime-test --skip-install
```

在 Electron PoC 目录执行静态检查与打包：

```bash
cd /Users/siyuan.li/Workspace/github/CosyVoice/electron_poc
npm run lint
npx tsc --noEmit
npm run package
```

额外启动开发态应用，确认主进程/渲染进程可以启动：

```bash
npm start
```

## 验证结果

### 1. runtime bundle 已生成

- bundle 路径：
  - `/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/dist/cosyvoice-desktop-runtime-darwin-20260329013821.tar.gz`
- bundle 大小：
  - 约 `321M`

### 2. Electron Forge package 成功

- package 输出目录：
  - `/Users/siyuan.li/Workspace/github/CosyVoice/electron_poc/out/electron_poc-darwin-arm64/`
- 应用路径：
  - `/Users/siyuan.li/Workspace/github/CosyVoice/electron_poc/out/electron_poc-darwin-arm64/electron_poc.app`

### 3. runtime bundle 已进入应用资源目录

在 `.app` 产物内实际确认到：

- `/Users/siyuan.li/Workspace/github/CosyVoice/electron_poc/out/electron_poc-darwin-arm64/electron_poc.app/Contents/Resources/cosyvoice-runtime/cosyvoice-desktop-runtime-darwin-20260329013821.tar.gz`

这与规格中期望的 `resources/cosyvoice-runtime/...` 布局一致。

### 4. 开发态应用可启动

`npm start` 成功完成以下步骤：

- Forge 启动流程通过
- Vite main / preload / renderer 构建通过
- Electron 应用被成功拉起

## 本次验证没有覆盖的内容

- 未在打包后的 `.app` 内实际点击执行一次 `infer_zero_shot`
- 未验证 Windows / Linux 平台的 bundle 与资源路径行为
- 未验证完全离线场景下 `wetext` 的首次资源获取表现

## 结论

本阶段可以确认：

- Electron Forge 可以承载当前 `desktop_runtime` bundle
- bundle 可以被稳定放入打包产物的资源目录
- PoC 的主进程、preload 与渲染进程启动链路已经连通

下一步应当优先在打包后的应用内完成一次真实的 `ping` 与 `infer_zero_shot` 冒烟验证，再进入模型目录选择、升级策略和正式 UI 接入。
