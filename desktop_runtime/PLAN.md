# CosyVoice Desktop Runtime Plan

## Goal

Build a standalone runtime subproject for desktop apps without modifying the upstream CosyVoice code in place.

The runtime should:

- load a local CosyVoice3 model once and keep it resident
- expose a small process protocol suitable for Electron
- avoid web server dependencies for the core inference path
- be packable with `conda-pack`
- support later integration into an Electron Playground

## Scope Boundary

This subproject is intentionally not a training, serving, or research environment.

Keep:

- local CosyVoice3 inference
- persistent worker process
- file-based audio output
- JSON line protocol over stdio

Exclude from desktop runtime packaging:

- `webui.py`
- FastAPI and gRPC servers
- Triton / TRT-LLM runtime
- training scripts
- export scripts
- examples and data prep tools
- vLLM integration

## Phases

### Phase 1: Minimal Runtime

Deliver a local-only runtime that can already be used by a desktop host process.

Deliverables:

- runtime project layout
- local-only CosyVoice3 loader with no direct `modelscope` dependency
- persistent worker process
- one-shot CLI for manual validation
- runtime-only dependency list
- local validation against the existing model

Acceptance:

- worker can load the model once
- worker can run at least `zero_shot`
- worker returns output path and metadata
- repeated requests reuse the same loaded model

Current note:

- the runtime loader no longer depends on `modelscope` directly for model loading
- `wetext` still triggers an indirect resource download path today and must be handled in a follow-up cleanup step

### Phase 2: Conda-Pack Distribution

Package the runtime as a relocatable environment.

Deliverables:

- `environment.yml` or lock input for runtime env
- packing script
- unpack / bootstrap script
- runtime health check after unpack

Acceptance:

- packaged runtime can be unpacked on a target machine
- worker starts from unpacked env without manual Python setup
- model path is configured externally

### Phase 3: Electron Integration

Integrate the packed runtime into Electron as a child worker process.

Deliverables:

- process contract for Electron main process
- startup / shutdown flow
- request queue and cancellation model
- output directory strategy
- error propagation format

Acceptance:

- Electron can launch the runtime
- Electron can submit synth requests and receive output metadata
- no HTTP server is required for local inference

## Current Runtime Decisions

- First runtime target is `Fun-CosyVoice3-0.5B-2512`
- First protocol is JSON lines over stdio
- First output format is WAV written to disk
- First supported mode is `zero_shot`
- `cross_lingual`, `instruct2`, and `vc` should follow after the worker contract is stable

## Risks

- upstream CosyVoice runtime imports are not packaged as a standalone library yet
- text normalization dependencies still need careful pruning, especially the current `wetext` resource bootstrap path
- model assets are large and will remain external to the packaged runtime
- macOS and Windows packaging will need separate validation
