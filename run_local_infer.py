import argparse
import os
import sys
import time

import torchaudio


ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
MATCHA_TTS_DIR = os.path.join(ROOT_DIR, 'third_party', 'Matcha-TTS')
if MATCHA_TTS_DIR not in sys.path:
    sys.path.append(MATCHA_TTS_DIR)

from cosyvoice.cli.cosyvoice import AutoModel


DEFAULT_MODEL_DIR = '/Users/siyuan.li/Workspace/models/Fun-CosyVoice3-0.5B-2512'
DEFAULT_TEXT = '你好，这是一段在本地 Mac 上使用 Fun-CosyVoice3 生成的测试语音。'
DEFAULT_PROMPT_TEXT = 'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。'
DEFAULT_PROMPT_WAV = os.path.join(ROOT_DIR, 'asset', 'zero_shot_prompt.wav')
DEFAULT_OUTPUT = os.path.join(ROOT_DIR, 'outputs', 'local_infer.wav')


def build_parser():
    parser = argparse.ArgumentParser(description='Run local zero-shot inference with CosyVoice3.')
    parser.add_argument('--model-dir', default=DEFAULT_MODEL_DIR, help='Local model directory or remote model id.')
    parser.add_argument('--text', default=DEFAULT_TEXT, help='Text to synthesize.')
    parser.add_argument('--prompt-text', default=DEFAULT_PROMPT_TEXT, help='Prompt text used for zero-shot cloning.')
    parser.add_argument('--prompt-wav', default=DEFAULT_PROMPT_WAV, help='Prompt wav used for zero-shot cloning.')
    parser.add_argument('--output', default=DEFAULT_OUTPUT, help='Output wav path.')
    parser.add_argument('--speed', type=float, default=1.0, help='Speech speed. Default: 1.0.')
    parser.add_argument('--stream', action='store_true', help='Enable streaming inference.')
    return parser


def main():
    args = build_parser().parse_args()
    output_path = os.path.abspath(args.output)
    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    print(f'Loading model from: {args.model_dir}', flush=True)
    load_start = time.time()
    cosyvoice = AutoModel(model_dir=args.model_dir)
    print(f'Model loaded in {time.time() - load_start:.2f}s, sample_rate={cosyvoice.sample_rate}', flush=True)
    if cosyvoice.__class__.__name__ == 'CosyVoice3' and '<|endofprompt|>' not in args.prompt_text:
        raise ValueError('CosyVoice3 requires <|endofprompt|> in --prompt-text to separate instruction and prompt transcript.')

    infer_start = time.time()
    saved_paths = []
    for index, result in enumerate(
        cosyvoice.inference_zero_shot(
            args.text,
            args.prompt_text,
            args.prompt_wav,
            stream=args.stream,
            speed=args.speed,
        )
    ):
        chunk_output = output_path
        if args.stream:
            stem, ext = os.path.splitext(output_path)
            chunk_output = f'{stem}_{index}{ext}'
        torchaudio.save(chunk_output, result['tts_speech'], cosyvoice.sample_rate)
        saved_paths.append(chunk_output)
        print(f'Saved: {chunk_output}', flush=True)

    if not saved_paths:
        raise RuntimeError('Inference produced no audio.')

    print(f'Done in {time.time() - infer_start:.2f}s', flush=True)
    print('Output files:', flush=True)
    for path in saved_paths:
        print(path, flush=True)


if __name__ == '__main__':
    main()
