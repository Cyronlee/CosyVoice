# Electron 打包接入规格

## 状态

- 状态：待执行
- 阶段：Phase 3 预研
- 主题：将 `desktop_runtime` 打包结果接入 Electron

## 目标

在现有 Conda-Pack 运行时基础上，验证是否可以将其作为 Electron 应用的一部分进行分发，并由 Electron 主进程负责生命周期管理。

## 背景

当前 Phase 2 已经证明：

- 运行时可以被打包为 bundle
- bundle 可以在目标目录中解包
- 解包后的环境可以直接执行 one-shot 与 worker 模式

下一步需要回答的问题不是“运行时能不能单独跑”，而是“Electron 能不能稳定地拉起这套运行时，并把它作为桌面应用的一部分交付给用户”。

## 范围

本规格聚焦：

- Electron 主进程如何解包和启动运行时
- 如何向 worker 发送请求并接收响应
- 如何管理模型路径、输出目录与日志
- 如何把运行时产物纳入 Electron 打包产物

不包含：

- 改造前端 UI
- 新增云端服务
- 重新设计 TTS 协议
- 一次性解决所有运行时依赖裁剪问题

## 输入假设

- 现有 `desktop_runtime` bundle 仍由 `pack_runtime.sh` 生成
- 模型目录在 Electron 安装包之外单独提供
- Electron 使用主进程拉起本地子进程，不走 HTTP
- 首个目标平台先从当前开发平台开始验证，再扩展到其他平台

## 交付物

- 一份 Electron 集成说明，明确：
  - bundle 存放位置
  - 首次启动时的解包位置
  - 解包完成后的运行命令
  - worker 协议封装方式
- 一个最小 Electron PoC，能够：
  - 启动时检查 bundle / 解包目录
  - 在需要时执行解包
  - 启动 `run_worker`
  - 发送 `ping`
  - 提交一次 `infer_zero_shot`
  - 收到输出路径与元数据
- 一份打包验证记录，说明 Electron 应用产物中是否成功包含运行时 bundle

## 推荐目录与产物布局

建议 Electron 侧采用以下布局：

- `resources/cosyvoice-runtime/cosyvoice-desktop-runtime-<platform>.tar.gz`
- `userData/cosyvoice-runtime/<version>/`
- `userData/cosyvoice-runtime/<version>/env/`
- `userData/cosyvoice-runtime/<version>/repo/`

原因：

- `resources/` 适合存放应用内置静态产物
- `userData/` 适合存放首次解包后的可写运行目录
- 版本化目录便于后续升级与回滚

## 启动流程

1. Electron 启动时定位内置 runtime bundle。
2. 检查 `userData` 下是否已有对应版本的解包目录。
3. 若不存在，则执行 `unpack_runtime.sh` 或由主进程等价实现解包逻辑。
4. 主进程以子进程方式启动 `bin/run_worker --model-dir <path>`。
5. 主进程通过 stdio 发送 JSON Line 请求。
6. 渲染进程通过 IPC 调用主进程接口，不直接接触 Python 进程。

## 验收标准

- Electron 应用启动后可以自动完成 runtime 检查与解包
- 主进程能够稳定拉起 worker
- `ping` 与一次 `infer_zero_shot` 调用可用
- 输出 WAV 可以落到约定目录
- 用户机器无需预装 Python 与 Conda
- 失败路径可以向前端返回结构化错误

## 主要风险

- `wetext` 当前仍可能触发首次联网行为，这会直接影响桌面应用首次启动体验
- 不同平台的运行时 bundle 无法互通，需要逐平台产物
- Electron 打包后资源路径与开发态路径不同，必须避免写死路径
- 首次解包耗时与磁盘占用需要被明确告知或可视化

## 建议执行顺序

1. 先做一个最小 Electron 主进程 PoC，只验证解包、拉起 worker、发送一次请求。
2. 再决定运行时 bundle 是在构建阶段直接复制，还是通过安装后首次下载。
3. 在 PoC 成功后，再处理模型目录选择、日志展示、错误提示和升级策略。
4. 最后再进入 UI 层接入与正式打包流程。

## 阻塞项

- 如果目标是“完全离线可用”，则需要先处理 `wetext` 的资源获取路径
- 如果目标是“更小的安装体积”，则需要先继续裁剪 Matcha 相关依赖链

## 相关文档

- `../../README.md`
- `../../docs/plan.md`
- `../001-conda-pack-pack/spec.md`
