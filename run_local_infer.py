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
DEFAULT_SOURCE_WAV = os.path.join(ROOT_DIR, 'asset', 'cross_lingual_prompt.wav')
DEFAULT_OUTPUT = os.path.join(ROOT_DIR, 'outputs', 'local_infer.wav')
MODE_CHOICES = ['sft', 'zero_shot', 'cross_lingual', 'instruct', 'vc', 'instruct2']


def build_parser():
    parser = argparse.ArgumentParser(
        description='Run local CosyVoice inference across multiple modes.'
    )
    parser.add_argument(
        '--mode',
        choices=MODE_CHOICES,
        default='zero_shot',
        help='Inference mode. Default: zero_shot.',
    )
    parser.add_argument(
        '--model-dir',
        default=DEFAULT_MODEL_DIR,
        help='Local model directory or remote model id.',
    )
    parser.add_argument('--text', default=DEFAULT_TEXT, help='Text to synthesize.')
    parser.add_argument(
        '--prompt-text',
        default=DEFAULT_PROMPT_TEXT,
        help='Prompt text or instruction text depending on the mode.',
    )
    parser.add_argument(
        '--prompt-wav',
        default=DEFAULT_PROMPT_WAV,
        help='Prompt wav used for zero-shot / cross-lingual / instruct2 / vc target voice.',
    )
    parser.add_argument(
        '--source-wav',
        default=DEFAULT_SOURCE_WAV,
        help='Source wav used by vc mode.',
    )
    parser.add_argument(
        '--spk-id',
        default='',
        help='Speaker id used by sft / instruct modes.',
    )
    parser.add_argument(
        '--zero-shot-spk-id',
        default='',
        help='Reuse a cached zero-shot speaker profile from spk2info.pt.',
    )
    parser.add_argument(
        '--register-zero-shot-spk',
        default='',
        help='Before inference, register prompt_text + prompt_wav as a reusable zero-shot speaker id.',
    )
    parser.add_argument(
        '--output',
        default=DEFAULT_OUTPUT,
        help='Output wav path. Multiple chunks will add numeric suffixes automatically.',
    )
    parser.add_argument(
        '--speed',
        type=float,
        default=1.0,
        help='Speech speed. Default: 1.0.',
    )
    parser.add_argument(
        '--stream',
        action='store_true',
        help='Enable streaming inference.',
    )
    parser.add_argument(
        '--text-frontend',
        dest='text_frontend',
        action='store_true',
        default=True,
        help='Enable text normalization frontend. Default: enabled.',
    )
    parser.add_argument(
        '--no-text-frontend',
        dest='text_frontend',
        action='store_false',
        help='Disable text normalization frontend.',
    )
    parser.add_argument(
        '--list-speakers',
        action='store_true',
        help='List available speaker ids from spk2info.pt and exit.',
    )
    return parser


def model_family_name(cosyvoice):
    return cosyvoice.__class__.__name__


def require_path(path, flag_name):
    if not path:
        raise ValueError(f'{flag_name} is required.')
    abs_path = os.path.abspath(path)
    if not os.path.exists(abs_path):
        raise FileNotFoundError(f'{flag_name} not found: {abs_path}')
    return abs_path


def ensure_parent_dir(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)


def validate_common_args(args):
    if args.speed <= 0:
        raise ValueError('--speed must be greater than 0.')


def validate_mode_args(args, cosyvoice):
    family = model_family_name(cosyvoice)

    if args.mode in {'sft', 'instruct'} and not args.spk_id:
        raise ValueError(f'--spk-id is required for mode={args.mode}.')

    if args.mode == 'sft' and family == 'CosyVoice3' and '<|endofprompt|>' not in args.text:
        raise ValueError(
            'CosyVoice3 sft requires <|endofprompt|> in --text.'
        )

    if args.mode == 'zero_shot':
        if not args.zero_shot_spk_id:
            require_path(args.prompt_wav, '--prompt-wav')
            if not args.prompt_text:
                raise ValueError('--prompt-text is required for zero_shot unless --zero-shot-spk-id is set.')
        if family == 'CosyVoice3' and not args.zero_shot_spk_id and '<|endofprompt|>' not in args.prompt_text:
            raise ValueError(
                'CosyVoice3 zero_shot requires <|endofprompt|> in --prompt-text to separate instruction and prompt transcript.'
            )

    if args.mode == 'cross_lingual':
        require_path(args.prompt_wav, '--prompt-wav')
        if family == 'CosyVoice3' and '<|endofprompt|>' not in args.text:
            raise ValueError(
                'CosyVoice3 cross_lingual requires <|endofprompt|> in --text.'
            )

    if args.mode == 'instruct':
        if family != 'CosyVoice':
            raise ValueError(
                f'mode=instruct is only implemented for CosyVoice 1.x models, but current model is {family}.'
            )
        if not args.prompt_text:
            raise ValueError('--prompt-text is required for instruct mode.')

    if args.mode == 'instruct2':
        if family not in {'CosyVoice2', 'CosyVoice3'}:
            raise ValueError(
                f'mode=instruct2 requires CosyVoice2/CosyVoice3, but current model is {family}.'
            )
        require_path(args.prompt_wav, '--prompt-wav')
        if not args.prompt_text:
            raise ValueError('--prompt-text is required for instruct2 mode.')
        if family == 'CosyVoice3' and '<|endofprompt|>' not in args.prompt_text:
            raise ValueError(
                'CosyVoice3 instruct2 requires <|endofprompt|> in --prompt-text.'
            )

    if args.mode == 'vc':
        require_path(args.source_wav, '--source-wav')
        require_path(args.prompt_wav, '--prompt-wav')

    if args.mode in {'sft', 'instruct'}:
        available_spks = cosyvoice.list_available_spks()
        if args.spk_id not in available_spks:
            raise ValueError(
                f'Unknown --spk-id {args.spk_id!r}. Available speaker ids: {available_spks}'
            )


def maybe_register_zero_shot_spk(args, cosyvoice):
    if not args.register_zero_shot_spk:
        return
    prompt_wav = require_path(args.prompt_wav, '--prompt-wav')
    if not args.prompt_text:
        raise ValueError('--prompt-text is required when using --register-zero-shot-spk.')
    print(
        f'Registering zero-shot speaker profile: {args.register_zero_shot_spk}',
        flush=True,
    )
    cosyvoice.add_zero_shot_spk(args.prompt_text, prompt_wav, args.register_zero_shot_spk)
    cosyvoice.save_spkinfo()
    print('Saved spk2info.pt with the new zero-shot speaker profile.', flush=True)


def create_inference_iterator(args, cosyvoice):
    if args.mode == 'sft':
        return cosyvoice.inference_sft(
            args.text,
            args.spk_id,
            stream=args.stream,
            speed=args.speed,
            text_frontend=args.text_frontend,
        )
    if args.mode == 'zero_shot':
        prompt_wav = '' if args.zero_shot_spk_id else require_path(args.prompt_wav, '--prompt-wav')
        return cosyvoice.inference_zero_shot(
            args.text,
            args.prompt_text,
            prompt_wav,
            zero_shot_spk_id=args.zero_shot_spk_id,
            stream=args.stream,
            speed=args.speed,
            text_frontend=args.text_frontend,
        )
    if args.mode == 'cross_lingual':
        return cosyvoice.inference_cross_lingual(
            args.text,
            require_path(args.prompt_wav, '--prompt-wav'),
            zero_shot_spk_id=args.zero_shot_spk_id,
            stream=args.stream,
            speed=args.speed,
            text_frontend=args.text_frontend,
        )
    if args.mode == 'instruct':
        return cosyvoice.inference_instruct(
            args.text,
            args.spk_id,
            args.prompt_text,
            stream=args.stream,
            speed=args.speed,
            text_frontend=args.text_frontend,
        )
    if args.mode == 'vc':
        return cosyvoice.inference_vc(
            require_path(args.source_wav, '--source-wav'),
            require_path(args.prompt_wav, '--prompt-wav'),
            stream=args.stream,
            speed=args.speed,
        )
    if args.mode == 'instruct2':
        return cosyvoice.inference_instruct2(
            args.text,
            args.prompt_text,
            require_path(args.prompt_wav, '--prompt-wav'),
            zero_shot_spk_id=args.zero_shot_spk_id,
            stream=args.stream,
            speed=args.speed,
            text_frontend=args.text_frontend,
        )
    raise ValueError(f'Unsupported mode: {args.mode}')


def build_output_path(output_path, index, multiple_outputs):
    if not multiple_outputs and index == 0:
        return output_path
    stem, ext = os.path.splitext(output_path)
    return f'{stem}_{index}{ext}'


def save_outputs(output_path, iterator, sample_rate, stream):
    saved_paths = []
    for index, result in enumerate(iterator):
        chunk_output = build_output_path(output_path, index, multiple_outputs=stream or index > 0)
        torchaudio.save(chunk_output, result['tts_speech'], sample_rate)
        saved_paths.append(chunk_output)
        print(f'Saved: {chunk_output}', flush=True)
    if not saved_paths:
        raise RuntimeError('Inference produced no audio.')
    return saved_paths


def main():
    args = build_parser().parse_args()
    validate_common_args(args)

    output_path = os.path.abspath(args.output)
    ensure_parent_dir(output_path)

    print(f'Loading model from: {args.model_dir}', flush=True)
    load_start = time.time()
    cosyvoice = AutoModel(model_dir=args.model_dir)
    print(
        f'Model loaded in {time.time() - load_start:.2f}s, family={model_family_name(cosyvoice)}, sample_rate={cosyvoice.sample_rate}',
        flush=True,
    )

    if args.list_speakers:
        speakers = cosyvoice.list_available_spks()
        print('Available speaker ids:', flush=True)
        for spk_id in speakers:
            print(spk_id, flush=True)
        return

    maybe_register_zero_shot_spk(args, cosyvoice)
    validate_mode_args(args, cosyvoice)

    print(f'Running mode={args.mode}', flush=True)
    infer_start = time.time()
    iterator = create_inference_iterator(args, cosyvoice)
    saved_paths = save_outputs(output_path, iterator, cosyvoice.sample_rate, args.stream)

    print(f'Done in {time.time() - infer_start:.2f}s', flush=True)
    print('Output files:', flush=True)
    for path in saved_paths:
        print(path, flush=True)


if __name__ == '__main__':
    main()
