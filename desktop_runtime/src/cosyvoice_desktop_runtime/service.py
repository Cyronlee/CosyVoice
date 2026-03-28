import contextlib
import io
import os
import sys
import time
from typing import Dict, List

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
            'model_dir': self.model_dir,
            'sample_rate': self.model.sample_rate,
            'load_seconds': round(self.loaded_at - start, 3),
        }

    def ensure_model(self):
        if self.model is None:
            raise RuntimeError('model is not loaded')

    def status(self) -> Dict:
        return {
            'loaded': self.model is not None,
            'model_dir': self.model_dir,
            'sample_rate': self.model.sample_rate if self.model else None,
            'loaded_at': self.loaded_at,
        }

    def infer_zero_shot(
        self,
        *,
        text: str,
        prompt_text: str,
        prompt_wav: str,
        output_path: str,
        speed: float = 1.0,
        stream: bool = False,
    ) -> Dict:
        self.ensure_model()
        output_path = os.path.abspath(output_path)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)

        saved_files: List[str] = []
        start = time.time()
        with self._redirect_runtime_output():
            for index, result in enumerate(
                self.model.inference_zero_shot(
                    text,
                    prompt_text,
                    prompt_wav,
                    stream=stream,
                    speed=speed,
                )
            ):
                chunk_output = output_path
                if stream:
                    stem, ext = os.path.splitext(output_path)
                    chunk_output = f'{stem}_{index}{ext}'
                torchaudio.save(chunk_output, result['tts_speech'], self.model.sample_rate)
                saved_files.append(chunk_output)

        return self._build_output_result(saved_files, time.time() - start)

    def infer_cross_lingual(
        self,
        *,
        text: str,
        prompt_wav: str,
        output_path: str,
        speed: float = 1.0,
        stream: bool = False,
    ) -> Dict:
        self.ensure_model()
        output_path = os.path.abspath(output_path)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)

        saved_files: List[str] = []
        start = time.time()
        with self._redirect_runtime_output():
            for index, result in enumerate(
                self.model.inference_cross_lingual(
                    text,
                    prompt_wav,
                    stream=stream,
                    speed=speed,
                )
            ):
                chunk_output = output_path
                if stream:
                    stem, ext = os.path.splitext(output_path)
                    chunk_output = f'{stem}_{index}{ext}'
                torchaudio.save(chunk_output, result['tts_speech'], self.model.sample_rate)
                saved_files.append(chunk_output)

        return self._build_output_result(saved_files, time.time() - start)

    def infer_instruct2(
        self,
        *,
        text: str,
        instruct_text: str,
        prompt_wav: str,
        output_path: str,
        speed: float = 1.0,
        stream: bool = False,
    ) -> Dict:
        self.ensure_model()
        output_path = os.path.abspath(output_path)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)

        saved_files: List[str] = []
        start = time.time()
        with self._redirect_runtime_output():
            for index, result in enumerate(
                self.model.inference_instruct2(
                    text,
                    instruct_text,
                    prompt_wav,
                    stream=stream,
                    speed=speed,
                )
            ):
                chunk_output = output_path
                if stream:
                    stem, ext = os.path.splitext(output_path)
                    chunk_output = f'{stem}_{index}{ext}'
                torchaudio.save(chunk_output, result['tts_speech'], self.model.sample_rate)
                saved_files.append(chunk_output)

        return self._build_output_result(saved_files, time.time() - start)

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
        output_path = os.path.abspath(output_path)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)

        saved_files: List[str] = []
        start = time.time()
        with self._redirect_runtime_output():
            for index, result in enumerate(
                self.model.inference_vc(
                    source_wav,
                    prompt_wav,
                    stream=stream,
                    speed=speed,
                )
            ):
                chunk_output = output_path
                if stream:
                    stem, ext = os.path.splitext(output_path)
                    chunk_output = f'{stem}_{index}{ext}'
                torchaudio.save(chunk_output, result['tts_speech'], self.model.sample_rate)
                saved_files.append(chunk_output)

        return self._build_output_result(saved_files, time.time() - start)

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

