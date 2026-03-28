import argparse
import os
import sys


CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
SRC_DIR = os.path.join(CURRENT_DIR, 'src')
if SRC_DIR not in sys.path:
    sys.path.append(SRC_DIR)

from cosyvoice_desktop_runtime.service import RuntimeService


def main():
    parser = argparse.ArgumentParser(description='Run a one-shot local CosyVoice3 zero-shot inference.')
    parser.add_argument('--model-dir', required=True)
    parser.add_argument('--text', required=True)
    parser.add_argument('--prompt-text', required=True)
    parser.add_argument('--prompt-wav', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--speed', type=float, default=1.0)
    parser.add_argument('--stream', action='store_true')
    args = parser.parse_args()

    runtime = RuntimeService()
    runtime.load_model(args.model_dir)
    result = runtime.infer_zero_shot(
        text=args.text,
        prompt_text=args.prompt_text,
        prompt_wav=args.prompt_wav,
        output_path=args.output,
        speed=args.speed,
        stream=args.stream,
    )
    print(result)


if __name__ == '__main__':
    main()

