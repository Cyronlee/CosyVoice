# 运行时依赖说明

本文说明 `desktop_runtime` 当前的依赖边界。

目标不是完整镜像环境中的每一个传递依赖，而是为以下能力维持一个紧凑、可理解的运行时依赖面：

- 加载本地 CosyVoice3 模型
- 在常驻 worker 中执行本地推理
- 为桌面宿主进程写出 WAV 输出

## 当前策略

运行时依赖文件仅保留两类包：

- 运行时路径中被直接导入的包
- 虽然不是业务代码显式使用，但上游模块在 import 时就会触发、因此事实必需的包

我们有意识地避免把与训练、服务化、演示无关的依赖一起带入运行时。

## 保留依赖

### 核心模型与音频运行时

- `torch`
- `torchaudio`
- `transformers`
- `HyperPyYAML`
- `numpy`
- `soundfile`
- `onnxruntime`
- `openai-whisper`
- `x-transformers`
- `omegaconf`

原因：

- 这些包直接参与 CosyVoice 模型加载、分词、ONNX 前端会话与推理执行

### 文本归一化与 tokenizer 路径

- `inflect`
- `wetext`
- `regex`
- `tiktoken`

原因：

- `inflect` 在 `cosyvoice/cli/frontend.py` 中被导入
- `wetext` 通过动态路径作为文本归一化 fallback
- `regex` 在 `cosyvoice/utils/frontend_utils.py` 中被导入
- `tiktoken` 在 `cosyvoice/tokenizer/tokenizer.py` 中被导入

### Matcha / flow / vocoder 的 import 时依赖

- `conformer`
- `diffusers`
- `einops`
- `scipy`
- `hydra-core`
- `lightning`
- `rich`
- `matplotlib`
- `gdown`
- `wget`

原因：

- `third_party/Matcha-TTS/matcha/models/components/decoder.py` 从 `conformer` 导入 `ConformerBlock`
- 同一个模块还会导入 `diffusers.models.activations.get_activation`
- CosyVoice 的 flow 与 hifigan 模块直接导入 `einops`
- `cosyvoice/hifigan/generator.py` 直接导入 `scipy.signal.get_window`
- `third_party/Matcha-TTS/matcha/models/components/flow_matching.py` 会导入 `matcha.utils.pylogger`
- 导入 `matcha.utils.pylogger` 会进一步触发 `matcha.utils.__init__`
- 这条链路最终会把 `hydra-core`、`lightning`、`rich`、`matplotlib`、`gdown` 与 `wget` 一起带进来

## 已从运行时基线中移除

- `networkx`
- `protobuf`
- `pyworld`

原因：

- 它们不在当前已验证的桌面运行时执行路径中
- 某些包虽然在仓库其他位置仍被使用，但不属于当前本地 CosyVoice3 桌面运行时路径

`librosa` 在 fresh env 验证后被重新加回，因为 YAML 驱动对象加载时仍然会解析到 `matcha.utils.audio`。

## 重要注意事项

### `wetext` 仍然会传递性引入 `modelscope`

桌面运行时已经不再直接使用 `modelscope` 进行模型加载。

但是：

- `wetext==0.0.4` 仍然把 `modelscope` 声明为依赖
- 当前文本归一化流程仍可能间接触发资源 bootstrap

这意味着运行时虽然已经去掉了直接模型加载依赖，但仍然没有完全摆脱 `modelscope` 的副作用。

### `pyworld` 仍需 fresh env 继续确认

`pyworld` 已从运行时基线中移除，因为它不属于当前已验证的桌面推理路径。

但是：

- 现有 `cosyvoice3` 环境在运行时启动阶段仍会打印 `pyworld` 相关 warning
- 从当前桌面运行时路径的代码检索来看，没有直接命中 `pyworld`

当前结论是：

- `pyworld` 已从收紧后的基线中去掉
- 仍需通过 fresh env 重建进一步证明它确实不是必需项

### 本文只描述当前已验证路径

当前已验证路径包括：

- 本地 CosyVoice3 模型加载
- `zero_shot` 推理
- 常驻 worker 进程
- 只保留推理相关顶层键的最小 YAML 加载

如果后续阶段增加更多模式，或替换文本归一化路径，这个依赖边界也会随之变化。

## 下一批清理候选项

这些项需要在 fresh env 中验证，不能只靠猜测：

- 替换或内置当前 `wetext` 资源路径
- 收窄或替换当前 HyperPyYAML 加载路径，避免导入无关上游模块
- 确认是否可以通过缩小 Matcha 导入面来去掉 `conformer`
- 确认是否可以通过替换窄范围工具导入来去掉 `diffusers`
- 打断当前 `matcha.utils.__init__` 导入链，去掉 `hydra-core`、`lightning`、`rich`、`matplotlib`、`gdown`、`wget`
- 验证 `pyworld` 是否真的已经不在 fresh desktop runtime 路径中
- 确认是否需要为 `conda-pack` 稳定性显式锁定更多传递依赖
