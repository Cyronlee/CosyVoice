import contextlib
import os
import sys
import time
from typing import Dict, Iterable, List

import torchaudio

from .bootstrap import bootstrap_repo_imports


bootstrap_repo_imports()
from .local_cosyvoice3 import LocalCosyVoice3


class RuntimeService:
    def __init__(self):
        self.model = None
        self.model_dir = None
        self.loaded_at = None

    @contextlib.contextmanager
    def _redirect_runtime_output(self):
        with contextlib.redirect_stdout(sys.stderr):
            yield

    def load_model(self, model_dir: str) -> Dict:
        model_dir = os.path.abspath(model_dir)
        start = time.time()
        with self._redirect_runtime_output():
            self.model = LocalCosyVoice3(model_dir=model_dir)
        self.model_dir = model_dir
        self.loaded_at = time.time()
        return {
            'family': 'CosyVoice3',
            'model_dir': self.model_dir,
            'sample_rate': self.model.sample_rate,
            'load_seconds': round(self.loaded_at - start, 3),
        }

    def ensure_model(self):
        if self.model is None:
            raise RuntimeError('model is not loaded')

    def status(self) -> Dict:
        return {
            'family': 'CosyVoice3',
            'loaded': self.model is not None,
            'model_dir': self.model_dir,
            'sample_rate': self.model.sample_rate if self.model else None,
            'loaded_at': self.loaded_at,
        }

    def list_speakers(self) -> Dict:
        self.ensure_model()
        speakers = self.model.list_available_spks()
        return {
            'count': len(speakers),
            'speakers': speakers,
        }

    def infer_sft(
        self,
        *,
        text: str,
        spk_id: str,
        output_path: str,
        speed: float = 1.0,
        stream: bool = False,
        text_frontend: bool = True,
    ) -> Dict:
        self.ensure_model()
        self._validate_speed(speed)
        self._require_endofprompt(text, 'CosyVoice3 sft requires <|endofprompt|> in --text.')
        self._validate_speaker_id(spk_id)
        return self._save_inference_outputs(
            output_path,
            self.model.inference_sft(
                text,
                spk_id,
                stream=stream,
                speed=speed,
                text_frontend=text_frontend,
            ),
            stream=stream,
        )

    def infer_zero_shot(
        self,
        *,
        text: str,
        prompt_text: str,
        prompt_wav: str,
        output_path: str,
        zero_shot_spk_id: str = '',
        register_zero_shot_spk: str = '',
        speed: float = 1.0,
        stream: bool = False,
        text_frontend: bool = True,
    ) -> Dict:
        self.ensure_model()
        self._validate_speed(speed)
        prompt_wav_path = ''
        if not zero_shot_spk_id:
            if not prompt_text:
                raise ValueError('--prompt-text is required for zero_shot unless --zero-shot-spk-id is set.')
            self._require_endofprompt(
                prompt_text,
                'CosyVoice3 zero_shot requires <|endofprompt|> in --prompt-text to separate instruction and prompt transcript.',
            )
            prompt_wav_path = self._require_existing_path(prompt_wav, '--prompt-wav')
        if register_zero_shot_spk:
            if not prompt_text:
                raise ValueError('--prompt-text is required when using --register-zero-shot-spk.')
            self._require_endofprompt(
                prompt_text,
                'CosyVoice3 zero_shot requires <|endofprompt|> in --prompt-text to separate instruction and prompt transcript.',
            )
            prompt_wav_path = self._require_existing_path(prompt_wav, '--prompt-wav')
            self._register_zero_shot_speaker(prompt_text, prompt_wav_path, register_zero_shot_spk)

        return self._save_inference_outputs(
            output_path,
            self.model.inference_zero_shot(
                text,
                prompt_text,
                prompt_wav_path,
                zero_shot_spk_id=zero_shot_spk_id,
                stream=stream,
                speed=speed,
                text_frontend=text_frontend,
            ),
            stream=stream,
        )

    def infer_cross_lingual(
        self,
        *,
        text: str,
        prompt_wav: str,
        output_path: str,
        zero_shot_spk_id: str = '',
        speed: float = 1.0,
        stream: bool = False,
        text_frontend: bool = True,
    ) -> Dict:
        self.ensure_model()
        self._validate_speed(speed)
        self._require_endofprompt(text, 'CosyVoice3 cross_lingual requires <|endofprompt|> in --text.')
        prompt_wav_path = self._require_existing_path(prompt_wav, '--prompt-wav')
        return self._save_inference_outputs(
            output_path,
            self.model.inference_cross_lingual(
                text,
                prompt_wav_path,
                zero_shot_spk_id=zero_shot_spk_id,
                stream=stream,
                speed=speed,
                text_frontend=text_frontend,
            ),
            stream=stream,
        )

    def infer_instruct(
        self,
        *,
        text: str,
        spk_id: str,
        instruct_text: str,
        output_path: str,
        speed: float = 1.0,
        stream: bool = False,
        text_frontend: bool = True,
    ) -> Dict:
        self.ensure_model()
        raise RuntimeError(
            'mode=instruct is only implemented for CosyVoice 1.x models, but current model is CosyVoice3.'
        )

    def infer_instruct2(
        self,
        *,
        text: str,
        instruct_text: str,
        prompt_wav: str,
        output_path: str,
        zero_shot_spk_id: str = '',
        speed: float = 1.0,
        stream: bool = False,
        text_frontend: bool = True,
    ) -> Dict:
        self.ensure_model()
        self._validate_speed(speed)
        prompt_wav_path = self._require_existing_path(prompt_wav, '--prompt-wav')
        if not instruct_text:
            raise ValueError('--prompt-text is required for instruct2 mode.')
        self._require_endofprompt(
            instruct_text,
            'CosyVoice3 instruct2 requires <|endofprompt|> in --prompt-text.',
        )
        return self._save_inference_outputs(
            output_path,
            self.model.inference_instruct2(
                text,
                instruct_text,
                prompt_wav_path,
                zero_shot_spk_id=zero_shot_spk_id,
                stream=stream,
                speed=speed,
                text_frontend=text_frontend,
            ),
            stream=stream,
        )

    def infer_vc(
        self,
        *,
        source_wav: str,
        prompt_wav: str,
        output_path: str,
        speed: float = 1.0,
        stream: bool = False,
    ) -> Dict:
        self.ensure_model()
        self._validate_speed(speed)
        return self._save_inference_outputs(
            output_path,
            self.model.inference_vc(
                self._require_existing_path(source_wav, '--source-wav'),
                self._require_existing_path(prompt_wav, '--prompt-wav'),
                stream=stream,
                speed=speed,
            ),
            stream=stream,
        )

    def _register_zero_shot_speaker(
        self,
        prompt_text: str,
        prompt_wav: str,
        zero_shot_spk_id: str,
    ) -> None:
        with self._redirect_runtime_output():
            self.model.add_zero_shot_spk(prompt_text, prompt_wav, zero_shot_spk_id)
            self.model.save_spkinfo()

    def _save_inference_outputs(
        self,
        output_path: str,
        iterator: Iterable[Dict],
        *,
        stream: bool,
    ) -> Dict:
        output_path = os.path.abspath(output_path)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)

        saved_files: List[str] = []
        start = time.time()
        with self._redirect_runtime_output():
            for index, result in enumerate(iterator):
                chunk_output = self._build_output_path(
                    output_path,
                    index,
                    multiple_outputs=stream or index > 0,
                )
                torchaudio.save(chunk_output, result['tts_speech'], self.model.sample_rate)
                saved_files.append(chunk_output)

        return self._build_output_result(saved_files, time.time() - start)

    def _build_output_path(self, output_path: str, index: int, *, multiple_outputs: bool) -> str:
        if not multiple_outputs and index == 0:
            return output_path
        stem, ext = os.path.splitext(output_path)
        return f'{stem}_{index}{ext}'

    def _require_existing_path(self, path_value: str, flag_name: str) -> str:
        if not path_value:
            raise ValueError(f'{flag_name} is required.')
        normalized = os.path.abspath(path_value)
        if not os.path.exists(normalized):
            raise FileNotFoundError(f'{flag_name} not found: {normalized}')
        return normalized

    def _require_endofprompt(self, value: str, message: str) -> None:
        if '<|endofprompt|>' not in value:
            raise ValueError(message)

    def _validate_speed(self, speed: float) -> None:
        if speed <= 0:
            raise ValueError('--speed must be greater than 0.')

    def _validate_speaker_id(self, spk_id: str) -> None:
        if not spk_id:
            raise ValueError('--spk-id is required.')
        available = self.model.list_available_spks()
        if spk_id not in available:
            raise ValueError(f'Unknown --spk-id {spk_id!r}. Available speaker ids: {available}')

    def _build_output_result(self, saved_files: List[str], infer_seconds: float) -> Dict:
        if not saved_files:
            raise RuntimeError('inference produced no audio')
        last_path = saved_files[-1]
        waveform, sample_rate = torchaudio.load(last_path)
        return {
            'output_files': saved_files,
            'output_path': last_path,
            'sample_rate': sample_rate,
            'duration_seconds': round(waveform.shape[1] / sample_rate, 3),
            'infer_seconds': round(infer_seconds, 3),
        }
