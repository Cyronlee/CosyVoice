# CosyVoice Desktop Runtime

This is a standalone runtime subproject for desktop integration work.

It does not modify the upstream CosyVoice files in place. Instead, it adds a minimal runtime layer on top of the local repository so the runtime can evolve independently toward:

- persistent local inference
- `conda-pack` packaging
- Electron integration

## Status

Current phase: Phase 1

Implemented now:

- local-only CosyVoice3 loader
- persistent stdio worker
- one-shot CLI for manual inference
- runtime-only requirements file

## Layout

- `PLAN.md`: phased plan for runtime, packaging, and Electron integration
- `requirements.runtime.txt`: runtime-only dependency baseline
- `src/cosyvoice_desktop_runtime/`: runtime package
- `run_worker.py`: start persistent worker
- `run_once.py`: run a one-shot local inference

## Quick Start

Use the existing `cosyvoice3` conda env first:

```bash
cd /Users/siyuan.li/Workspace/github/CosyVoice
conda activate cosyvoice3
./desktop_runtime/install_runtime.sh
```

Run one-shot inference:

```bash
python desktop_runtime/run_once.py \
  --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512 \
  --text "这是 desktop runtime 生成的测试音频。" \
  --prompt-text "You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。" \
  --prompt-wav /Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav \
  --output /Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/output/runtime_test.wav
```

Run the persistent worker:

```bash
python desktop_runtime/run_worker.py --model-dir /Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512
```

Example request:

```json
{"id":"1","method":"ping","params":{}}
{"id":"2","method":"infer_zero_shot","params":{"text":"你好，这是 Electron runtime 的测试。","prompt_text":"You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。","prompt_wav":"/Users/siyuan.li/Workspace/github/CosyVoice/asset/zero_shot_prompt.wav","output_path":"/Users/siyuan.li/Workspace/github/CosyVoice/desktop_runtime/output/worker_test.wav"}}
```

## Notes

- This runtime currently targets local CosyVoice3 models only.
- The model itself is expected to be provided separately by the user or a later model manager.
- The worker protocol is intentionally simple and stable enough for Electron main-process integration.
- The runtime loader does not call `modelscope` for model loading anymore, but the current `wetext` text-normalization path still performs an indirect resource bootstrap that needs a later cleanup pass.
- `openai-whisper==20231117` needs `--no-build-isolation` during installation, so use `install_runtime.sh` instead of a bare `pip install -r`.
- The runtime now trims `cosyvoice3.yaml` to the inference-only top-level keys before loading it, which avoids pulling in unrelated dataset/training imports such as `pyarrow`.
