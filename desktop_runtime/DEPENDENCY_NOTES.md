# Runtime Dependency Notes

This document explains the current dependency boundary for `desktop_runtime`.

The goal is not to mirror every transitive package in the environment. The goal is to keep a tight, understandable runtime dependency surface for:

- loading a local CosyVoice3 model
- running local inference in a persistent worker
- writing WAV output for a desktop host process

## Current Strategy

The runtime requirements file keeps packages that are directly imported by the runtime path or are effectively required because imported upstream modules import them at module load time.

We intentionally avoid keeping unrelated training, serving, and demo dependencies here.

## Keep

### Core model and audio runtime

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

Reason:

- these are used directly by CosyVoice model loading, tokenization, ONNX frontend sessions, and inference execution

### Text normalization and tokenizer path

- `inflect`
- `wetext`
- `regex`
- `tiktoken`

Reason:

- `inflect` is imported in `cosyvoice/cli/frontend.py`
- `wetext` is imported dynamically for text normalization fallback
- `regex` is imported in `cosyvoice/utils/frontend_utils.py`
- `tiktoken` is imported in `cosyvoice/tokenizer/tokenizer.py`

### Matcha / flow / vocoder import-time requirements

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

Reason:

- `third_party/Matcha-TTS/matcha/models/components/decoder.py` imports `ConformerBlock` from `conformer`
- the same module imports `diffusers.models.activations.get_activation`
- CosyVoice flow and hifigan modules directly import `einops`
- `cosyvoice/hifigan/generator.py` directly imports `scipy.signal.get_window`
- `third_party/Matcha-TTS/matcha/models/components/flow_matching.py` imports `matcha.utils.pylogger`
- importing `matcha.utils.pylogger` triggers `matcha.utils.__init__`, which further imports `instantiators`, `logging_utils`, `rich_utils`, and `utils`
- that import chain currently pulls in `hydra-core`, `lightning`, `rich`, `matplotlib`, `gdown`, and `wget`

## Removed From Runtime Baseline

- `networkx`
- `protobuf`
- `pyworld`

Reason:

- they are not currently part of the validated desktop runtime execution path
- some of them are used elsewhere in the upstream repo, but not in the current local CosyVoice3 desktop runtime path

`librosa` was tested and added back after fresh-environment validation because `matcha.utils.audio` is resolved during YAML-driven object loading.

## Important Caveats

### `wetext` still pulls `modelscope` transitively

The desktop runtime no longer calls `modelscope` directly for model loading.

However:

- `wetext==0.0.4` declares `modelscope` as a package dependency
- current text normalization may still trigger indirect resource bootstrap behavior

This means the runtime is not yet fully free from `modelscope` side effects.

### `pyworld` needs fresh-environment verification

`pyworld` has been removed from the runtime baseline because it is not part of the current validated code path we traced for desktop inference.

However:

- the existing `cosyvoice3` environment still emits a `pyworld` import warning during runtime startup
- direct code search does not show `pyworld` in the current desktop runtime path

So the current conclusion is:

- `pyworld` is removed from the tightened baseline
- a fresh environment rebuild is still required to prove it is truly unnecessary

### This file is about the current validated path

The validated path today is:

- local CosyVoice3 model loading
- zero-shot inference
- persistent worker process
- minimal YAML loading limited to inference-related top-level keys

If later phases add other modes or replace text normalization, this dependency boundary may change.

## Next Cleanup Candidates

These should be validated in a fresh environment, not guessed:

- replace or vendor the current `wetext` resource path
- reduce or replace the current HyperPyYAML loading path so even fewer unrelated upstream modules are imported
- confirm whether `conformer` can be avoided by isolating the imported Matcha module surface
- confirm whether `diffusers` can be removed by replacing a narrow utility import
- break the current `matcha.utils.__init__` import chain so `hydra-core`, `lightning`, `rich`, `matplotlib`, `gdown`, and `wget` stop being runtime requirements
- verify whether `pyworld` is truly absent from the fresh desktop runtime path
- verify whether additional transitive dependencies should be pinned explicitly for `conda-pack` stability
