# CosyVoice Electron Local Infer Workbench

这个目录现在不再只是 `infer_zero_shot` 打包 PoC，而是一个对齐
[run_local_infer.py](/Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py) 与
[RUN_LOCAL_INFER_USAGE.md](/Users/siyuan.li/Workspace/github/CosyVoice/RUN_LOCAL_INFER_USAGE.md)
功能面的 Electron 本地推理工作台。

当前范围：

- 仅支持 `CosyVoice3`
- Electron 前端与 `desktop_runtime` worker 协议一起扩展
- 支持文档中的完整参数面与模式切换
- DevTools 控制台可实时看到后端日志

## 当前支持的模式

- `sft`
- `zero_shot`
- `cross_lingual`
- `instruct`
- `vc`
- `instruct2`

说明：

- `instruct` 模式在 UI 中保留，但会按照文档与脚本语义，在 `CosyVoice3` 下返回明确报错
- 其余模式按 `CosyVoice3` 路径执行

## 当前支持的参数能力

- `spk-id`
- `zero-shot-spk-id`
- `register-zero-shot-spk`
- `speed`
- `stream`
- `text_frontend` / `no-text-frontend`
- `list-speakers`
- 各模式对应的 `prompt_text` / `prompt_wav` / `source_wav`
- `CosyVoice3` 下 `<|endofprompt|>` 的显式校验

## 前端行为

Electron UI 现在会：

- 显示 6 个模式切换按钮
- 按模式动态显示所需字段
- 为每个模式放入与文档一致的示例 placeholder
- 支持列出 `spk2info.pt` 中的 speaker id，并填充到输入候选项
- 在 `zero_shot` 模式下注册新的 zero-shot speaker，并在成功后刷新 speaker 列表
- 在诊断面板里展示：
  - 当前 runtime state
  - 最近一次结果
  - 后端实时日志

## 后端日志监看

为了便于调试，主进程会把以下日志桥接到渲染进程：

- runtime 解包与 worker 生命周期日志
- worker stderr 输出
- 发给 worker 的 JSON Line 请求
- worker 返回的 JSON Line 响应
- `tar` / `conda-unpack` 等命令的输出

查看方式：

1. 启动应用
2. 打开 Electron DevTools
3. 在 Console 中查看带有 `runtime:*` 前缀的日志

日志也会同步显示在应用内的 `Diagnostics` 面板中。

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
npm install
npm start
```

开发态下，应用会从以下目录寻找最新 bundle：

- `/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/dist/`

## 打包

```bash
cd /Users/siyuan.li/Workspace/github/CosyVoice/electron_poc
npm run package
```

打包前，Forge 会执行：

1. 从 `desktop_runtime/dist/` 选择最近生成的 `*.tar.gz`
2. 复制到 `electron_poc/.runtime-resources/cosyvoice-runtime/`
3. 通过 `packagerConfig.extraResource` 将其写入应用资源目录

## 运行时布局

- Bundle：
  - 开发态：`desktop_runtime/dist/*.tar.gz`
  - 打包态：`process.resourcesPath/cosyvoice-runtime/*.tar.gz`
- 解包目录：
  - `app.getPath('userData')/cosyvoice-runtime/<bundle-stem>/`
- 输出目录：
  - `app.getPath('userData')/outputs/`
- worker 日志文件：
  - `app.getPath('userData')/logs/cosyvoice-runtime-worker.log`

## 仍未处理的范围

- 不支持 `CosyVoice1` / `CosyVoice2`
- 不把模型目录随 Electron 应用一起分发
- 不处理 `wetext` 首次联网问题
- 不处理正式产品化的界面设计与安装体验
