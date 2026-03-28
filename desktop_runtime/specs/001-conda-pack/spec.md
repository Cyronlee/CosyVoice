# Phase 2：Conda-Pack 规格归档

## 状态

- 状态：已归档
- 阶段：Phase 2
- 主题：Conda-Pack 运行时打包

## 背景

在完成最小运行时之后，需要把 `desktop_runtime` 进一步整理为可迁移的打包产物，使目标机器无需手动安装 Python 或 Conda，即可运行本地推理 worker。

## 本阶段目标

- 为桌面运行时补充可复现的环境输入
- 提供 `conda-pack` 打包脚本
- 提供解包 / bootstrap 脚本
- 提供解包后的健康检查脚本
- 验证打包产物可以执行 one-shot 推理
- 验证打包产物可以启动 worker 并处理至少一个请求

## 完成情况

已完成：

- 新增 `environment.yml` 作为打包环境输入
- 新增 `pack_runtime.sh` 生成 bundle
- 新增 `unpack_runtime.sh` 完成解包与 wrapper 生成
- 新增 `healthcheck_runtime.py` 执行解包后的端到端检查
- 真实完成一次 `pack -> unpack -> healthcheck` 验证链路

本阶段产物：

- `desktop_runtime/environment.yml`
- `desktop_runtime/pack_runtime.sh`
- `desktop_runtime/unpack_runtime.sh`
- `desktop_runtime/healthcheck_runtime.py`

## 验证结果

### 已验证

- 独立子项目结构已经建立
- 最小运行时 worker 已实现
- one-shot CLI 已实现
- 运行时依赖基线已收紧并记录
- fresh conda 环境验证已完成
- fresh env 下的 one-shot 推理可用
- fresh env 下的 worker 推理可用
- 打包后的 bundle 可成功解包
- 解包后的运行时可成功完成：
  - Python 可执行检查
  - import 检查
  - 模型加载检查
  - one-shot 推理检查
  - worker 请求检查

仓库内已验证输出：

- `/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/output/fresh_env_runtime_test_4.wav`
- `/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/output/fresh_env_worker_test.wav`

## 关键结论

### 已确认

- 模型加载不再直接依赖 `modelscope`
- 当前桌面运行时路径不需要 `pyworld`
- 将 `cosyvoice3.yaml` 收窄到推理相关顶层键后，可以避开 `pyarrow` 等无关导入
- `openai-whisper==20231117` 必须通过 `--no-build-isolation` 安装

### 仍然成立

- `wetext` 仍然会传递性引入 `modelscope`
- `wetext` 仍然会触发资源 bootstrap / 网络行为
- `Matcha-TTS` 的 import 链仍然会带入超出推理 UX 的额外依赖

## 本阶段设计约束

- 运行时依赖必须通过 `./desktop_runtime/install_runtime.sh` 安装
- 不允许直接使用 `pip install -r desktop_runtime/requirements.runtime.txt`
- 打包 bundle 需要同时包含最小 repo 快照，因为当前运行时仍直接依赖：
  - `cosyvoice/`
  - `third_party/Matcha-TTS/`
  - `asset/zero_shot_prompt.wav`

## 已知未闭环项

以下问题没有阻断 Phase 2 归档，但仍需后续处理：

- 是否在 bundle 中内置 `wetext` 相关缓存资源
- 是否接受首次运行时的网络 bootstrap
- 如果不接受首次联网，是否替换或内置当前 `wetext` 路径
- 是否在进入 Electron 前继续裁剪 Matcha import 链

## 后续清理目标

- 降低 Matcha import 污染：
  - `hydra-core`
  - `lightning`
  - `rich`
  - `matplotlib`
  - `gdown`
  - `wget`
- 重新评估能否通过收窄 Matcha 导入面去掉 `conformer` 与 `diffusers`
- 去掉 `wetext` 导致的剩余 `modelscope` 间接行为

## 相关文档

- `../../README.md`
- `../../docs/plan.md`
- `../../docs/dependency-notes.md`
