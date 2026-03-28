# CosyVoice Desktop Runtime 计划

## 目标

在不直接修改上游 CosyVoice 代码的前提下，为桌面应用构建一个独立的运行时子项目。

这个运行时应当能够：

- 加载本地 CosyVoice3 模型并常驻内存
- 暴露适合 Electron 使用的小型进程协议
- 在核心推理路径中避免引入 Web 服务器依赖
- 支持通过 `conda-pack` 进行打包
- 为后续集成到 Electron Playground 做准备

## 范围边界

这个子项目明确不作为训练、服务化或研究环境。

保留范围：

- 本地 CosyVoice3 推理
- 常驻 worker 进程
- 基于文件的音频输出
- 基于 stdio 的 JSON Line 协议

不纳入桌面运行时打包范围：

- `webui.py`
- FastAPI 和 gRPC 服务
- Triton / TRT-LLM 运行时
- 训练脚本
- 导出脚本
- 示例与数据准备工具
- vLLM 集成

## 阶段划分

### Phase 1：最小运行时

交付一个本地优先的最小运行时，使桌面宿主进程可以直接接入。

交付物：

- 运行时项目结构
- 不直接依赖 `modelscope` 的本地 CosyVoice3 加载器
- 常驻 worker 进程
- 用于手工验证的 one-shot CLI
- 仅运行时依赖清单
- 基于现有模型的本地验证

验收标准：

- worker 可以只加载一次模型
- worker 至少可以执行 `zero_shot`
- worker 返回输出路径和基础元数据
- 重复请求会复用已加载模型

当前说明：

- 运行时加载器已经不再直接依赖 `modelscope` 进行模型加载
- `wetext` 仍然会间接触发资源下载路径，需要在后续清理阶段处理

### Phase 2：Conda-Pack 分发

将运行时打包为可迁移的环境。

交付物：

- 运行时环境的 `environment.yml` 或等价锁定输入
- 打包脚本
- 解包 / bootstrap 脚本
- 解包后的运行时健康检查

验收标准：

- 打包后的运行时可以在目标机器上解包
- 解包后的环境无需额外配置 Python 即可启动 worker
- 模型路径由外部显式提供

### Phase 3：Electron 集成

将打包后的运行时作为子进程接入 Electron。

交付物：

- 面向 Electron 主进程的进程协议约定
- 启动 / 关闭流程
- 请求队列与取消模型
- 输出目录策略
- 错误传播格式

验收标准：

- Electron 可以启动运行时
- Electron 可以提交合成请求并收到输出元数据
- 本地推理不依赖 HTTP 服务器

## 当前运行时决策

- 首个运行时目标模型为 `Fun-CosyVoice3-0.5B-2512`
- 首个协议采用基于 stdio 的 JSON Line
- 首个输出格式为落盘 WAV
- 首个支持模式为 `zero_shot`
- `cross_lingual`、`instruct2`、`vc` 在 worker 协议稳定后继续补充

## 风险

- 上游 CosyVoice 运行时代码还没有被打成一个真正独立的 Python 库
- 文本归一化依赖仍需进一步裁剪，尤其是 `wetext` 当前的资源 bootstrap 路径
- 模型资产体积较大，仍然需要保持为外部资源
- macOS 和 Windows 仍需分别验证打包行为
