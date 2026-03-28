# CosyVoice Desktop Runtime

这是一个面向桌面集成场景的独立运行时子项目。

它不会直接改写上游 CosyVoice 代码，而是在本地仓库之上增加一层最小运行时封装，使其可以独立演进到以下目标：

- 本地常驻推理
- `conda-pack` 打包分发
- Electron 集成

## 当前状态

当前阶段：Phase 2 已完成，下一步进入 Electron 集成规划。

已具备能力：

- 本地 CosyVoice3 加载器
- 基于 stdio 的常驻 worker
- 用于手工验证的 one-shot CLI
- 运行时依赖基线
- `conda-pack` 打包脚本
- 解包 / bootstrap 脚本
- 解包后的健康检查脚本

## 目录结构

核心脚本：

- `environment.yml`：打包环境输入
- `install_runtime.sh`：运行时依赖安装脚本
- `pack_runtime.sh`：生成运行时 bundle
- `unpack_runtime.sh`：解包 bundle 并生成 wrapper
- `healthcheck_runtime.py`：对解包后的运行时做端到端检查
- `run_once.py`：执行一次性推理
- `run_worker.py`：启动常驻 worker

文档目录：

- `docs/README.md`：文档索引
- `docs/plan.md`：阶段计划与范围说明
- `docs/dependency-notes.md`：依赖边界说明

规格目录：

- `specs/README.md`：规格索引
- `specs/001-conda-pack-pack/spec.md`：Phase 2 归档规格
- `specs/002-electron-packaging/spec.md`：Electron 打包接入规格

代码目录：

- `src/cosyvoice_desktop_runtime/`：运行时 Python 包

## 快速开始

先在现有 conda 环境中安装运行时依赖：

```bash
cd /Users/siyuan.li/Workspace/github/CosyVoice
conda activate cosyvoice3
./desktop_runtime/install_runtime.sh
```

执行 one-shot 推理：

```bash
python desktop_runtime/run_once.py \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text "这是 desktop runtime 生成的测试音频。" \
  --prompt-text "You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。" \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/output/runtime_test.wav
```

启动常驻 worker：

```bash
python desktop_runtime/run_worker.py --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512
```

示例请求：

```json
{"id":"1","method":"ping","params":{}}
{"id":"2","method":"infer_zero_shot","params":{"text":"你好，这是 Electron runtime 的测试。","prompt_text":"You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。","prompt_wav":"/Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav","output_path":"/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/output/worker_test.wav"}}
```

## Conda-Pack 工作流

创建一个干净的打包环境：

```bash
conda env create -f desktop_runtime/environment.yml -n desktop-runtime-test
conda run -n desktop-runtime-test bash ./desktop_runtime/install_runtime.sh
python -m pip install conda-pack
```

生成运行时 bundle：

```bash
./desktop_runtime/pack_runtime.sh --env-name desktop-runtime-test
```

当前 bundle 包含：

- 一个可迁移的 conda 环境归档
- 一份最小 repo 快照，包含 `desktop_runtime/`、`cosyvoice/`、`third_party/Matcha-TTS/` 与 `asset/zero_shot_prompt.wav`
- 一个描述 bundle 基本信息的 `manifest.json`

在目标目录解包并执行健康检查：

```bash
./desktop_runtime/unpack_runtime.sh \
  --bundle /path/to/cosyvoice-desktop-runtime-<platform>-<timestamp>.tar.gz \
  --target /tmp/cosyvoice-desktop-runtime \
  --run-healthcheck \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512
```

解包后可直接使用：

- `bin/run_once`
- `bin/run_worker`
- `bin/healthcheck`

## 说明

- 当前运行时只面向本地 CosyVoice3 模型
- 模型本身仍由外部单独提供
- 当前 bundle 仍携带 repo 快照，因为运行时还直接依赖本地 `cosyvoice/` 与 `third_party/Matcha-TTS/`
- 运行时虽然已去掉对 `modelscope` 的直接模型加载依赖，但 `wetext` 仍然会引发间接资源 bootstrap
- `openai-whisper==20231117` 需要 `--no-build-isolation` 安装，因此必须使用 `install_runtime.sh`
- 当前 YAML 加载已缩小到推理相关顶层键，以避免拉入 `pyarrow` 等无关导入
