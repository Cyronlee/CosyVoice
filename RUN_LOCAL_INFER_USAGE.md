# `run_local_infer.py` 使用说明

脚本位置: [run_local_infer.py](/Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py)

这个脚本现在支持 `cosyvoice/cli/cosyvoice.py` 中的 6 种推理入口：

- `sft`
- `zero_shot`
- `cross_lingual`
- `instruct`
- `vc`
- `instruct2`

## 运行环境

当前机器上实际跑通时使用的是 `cosyvoice3` conda 环境：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py --help
```

当前验证使用的模型目录：

```text
/Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512
```

当前验证使用的音频资源：

```text
/Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav
/Users/siyuan.li/Workspace/github/CosyVoice/asset/cross_lingual_prompt.wav
```

## 基本用法

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode zero_shot \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text '你好，这是一段测试语音。' \
  --prompt-text 'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。' \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/demo.wav
```

常用参数：

- `--mode`: 推理模式，取值为 `sft` / `zero_shot` / `cross_lingual` / `instruct` / `vc` / `instruct2`
- `--model-dir`: 模型目录
- `--text`: 目标文本；`vc` 模式不使用
- `--prompt-text`: `zero_shot` / `instruct` / `instruct2` 使用；在 `CosyVoice3` 下要按模式包含 `<|endofprompt|>`
- `--prompt-wav`: 参考音频；`sft` 不使用
- `--source-wav`: 仅 `vc` 使用
- `--spk-id`: `sft` / `instruct` 使用
- `--zero-shot-spk-id`: 复用已经缓存到 `spk2info.pt` 的 zero-shot 说话人
- `--register-zero-shot-spk`: 先把 `prompt_text + prompt_wav` 注册为新的 zero-shot speaker id
- `--speed`: 语速倍率
- `--stream`: 流式输出，输出文件会自动加 `_0`、`_1` 后缀
- `--no-text-frontend`: 关闭文本前处理
- `--list-speakers`: 列出 `spk2info.pt` 中可用的 speaker id 后退出

## 查看可用 speaker id

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --list-speakers
```

当前这份 CosyVoice 3 模型实际列出的 speaker id：

- `中文女`
- `中文男`
- `日语男`
- `粤语女`
- `英文女`
- `英文男`
- `韩语女`

## 各模式说明

### 1. `sft`

适用场景：使用 `spk2info.pt` 中已有的 speaker id 直接合成。

CosyVoice 3 注意事项：

- 当前模型上 `sft` 可以运行通过
- 但 `--text` 必须包含 `<|endofprompt|>`

示例：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode sft \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --spk-id 中文女 \
  --text 'You are a helpful assistant.<|endofprompt|>你好，这是 SFT 测试。' \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_sft.wav
```

### 2. `zero_shot`

适用场景：用一段参考音频克隆音色，再读新文本。

CosyVoice 3 注意事项：

- `--prompt-text` 必须包含 `<|endofprompt|>`

示例：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode zero_shot \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text '你好，这是 zero shot 测试。' \
  --prompt-text 'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。' \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_zero_shot.wav
```

### 3. `cross_lingual`

适用场景：用参考音色跨语言或跨方言朗读。

CosyVoice 3 注意事项：

- `--text` 必须包含 `<|endofprompt|>`
- 语言标签可以直接放在文本里，比如 `<|en|>`

示例：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode cross_lingual \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text 'You are a helpful assistant.<|endofprompt|><|en|>Hello, this is a cross lingual test.' \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/cross_lingual_prompt.wav \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_cross_lingual.wav
```

### 4. `instruct`

适用场景：CosyVoice 1.x 的内置 speaker + 指令控制。

当前限制：

- 这个模式在代码层只支持 `CosyVoice` 一代模型
- 当前这份 `CosyVoice3` 模型会被脚本直接拦截，不会假装可用

如果你对着当前模型运行，会得到类似提示：

```text
mode=instruct is only implemented for CosyVoice 1.x models, but current model is CosyVoice3.
```

### 5. `vc`

适用场景：保留 `source_wav` 的内容，把声音转换成 `prompt_wav` 的音色。

示例：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode vc \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --source-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/cross_lingual_prompt.wav \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_vc.wav
```

### 6. `instruct2`

适用场景：参考音色 + 指令控制。适合 CosyVoice 2 / 3。

CosyVoice 3 注意事项：

- `--prompt-text` 必须包含 `<|endofprompt|>`

示例：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode instruct2 \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text '请把这句话说得更快一点。' \
  --prompt-text 'You are a helpful assistant. 请用尽可能快地语速说一句话。<|endofprompt|>' \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_instruct2.wav
```

## zero-shot speaker profile 复用

如果你想把一组 `prompt_text + prompt_wav` 缓存进模型目录下的 `spk2info.pt`，可以这样做：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode zero_shot \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text '你好，这是缓存 speaker 的测试。' \
  --prompt-text 'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。' \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav \
  --register-zero-shot-spk my_zero_shot_spk \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/register_then_infer.wav
```

下次复用：

```bash
conda run -n cosyvoice3 python /Users/siyuan.li/Workspace/github/CosyVoice/run_local_infer.py \
  --mode zero_shot \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text '你好，这是复用缓存 speaker 的测试。' \
  --zero-shot-spk-id my_zero_shot_spk \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/outputs/reuse_zero_shot_spk.wav
```

## 本次实际验证结果

当前环境：

- 模型：`Fun-CosyVoice3-0.5B-2512`
- 日期：`2026-03-30`

已实际生成成功的输出：

- `/Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_sft.wav`
- `/Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_zero_shot.wav`
- `/Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_cross_lingual.wav`
- `/Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_instruct2.wav`
- `/Users/siyuan.li/Workspace/github/CosyVoice/outputs/verify_vc.wav`

已实际验证为当前模型不支持的模式：

- `instruct`

## 备注

- 当前脚本会先加载模型，再做模式兼容校验；所以即使模式不支持，也会先花一点时间完成模型加载。
- 当前 CosyVoice 3 模型在 `sft`、`zero_shot`、`cross_lingual`、`instruct2` 上都对 `<|endofprompt|>` 有输入格式要求，但要求落在不同参数上，脚本已经显式校验。
