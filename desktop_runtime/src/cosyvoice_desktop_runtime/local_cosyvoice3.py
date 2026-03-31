import os
import time
from io import StringIO
from typing import Dict, Iterable, List

from hyperpyyaml import load_hyperpyyaml
import torch

from cosyvoice.cli.frontend import CosyVoiceFrontEnd
from cosyvoice.cli.model import CosyVoice3Model
from cosyvoice.utils.class_utils import get_model_type
from cosyvoice.utils.file_utils import logging


MINIMAL_YAML_KEYS = {
    'sample_rate',
    'llm_input_size',
    'llm_output_size',
    'spk_embed_dim',
    'qwen_pretrain_path',
    'token_frame_rate',
    'token_mel_ratio',
    'chunk_size',
    'num_decoding_left_chunks',
    'llm',
    'flow',
    'hift',
    'get_tokenizer',
    'allowed_special',
    'feat_extractor',
}


def _load_minimal_yaml_text(hyper_yaml_path: str) -> str:
    selected_lines: List[str] = []
    current_key = None
    keep_block = False

    with open(hyper_yaml_path, 'r') as handle:
        for line in handle:
            stripped = line.lstrip()
            is_top_level_key = bool(line.strip()) and not line.startswith((' ', '\t')) and not stripped.startswith('#') and ':' in line

            if is_top_level_key:
                current_key = line.split(':', 1)[0].strip()
                keep_block = current_key in MINIMAL_YAML_KEYS

            if keep_block:
                selected_lines.append(line)

    return ''.join(selected_lines)


class LocalCosyVoice3:
    def __init__(self, model_dir: str, fp16: bool = False):
        self.model_dir = os.path.abspath(model_dir)
        self.fp16 = fp16
        hyper_yaml_path = os.path.join(self.model_dir, 'cosyvoice3.yaml')
        if not os.path.exists(hyper_yaml_path):
            raise ValueError(f'{hyper_yaml_path} not found')

        minimal_yaml_text = _load_minimal_yaml_text(hyper_yaml_path)
        configs = load_hyperpyyaml(
            StringIO(minimal_yaml_text),
            overrides={'qwen_pretrain_path': os.path.join(self.model_dir, 'CosyVoice-BlankEN')},
        )

        if get_model_type(configs) != CosyVoice3Model:
            raise TypeError(f'do not use {self.model_dir} for CosyVoice3 initialization')

        self.frontend = CosyVoiceFrontEnd(
            configs['get_tokenizer'],
            configs['feat_extractor'],
            os.path.join(self.model_dir, 'campplus.onnx'),
            os.path.join(self.model_dir, 'speech_tokenizer_v3.onnx'),
            os.path.join(self.model_dir, 'spk2info.pt'),
            configs['allowed_special'],
        )
        self.sample_rate = configs['sample_rate']

        if not torch.cuda.is_available() and self.fp16:
            self.fp16 = False
            logging.warning('no cuda device, set fp16 to False')

        self.model = CosyVoice3Model(configs['llm'], configs['flow'], configs['hift'], self.fp16)
        self.model.load(
            os.path.join(self.model_dir, 'llm.pt'),
            os.path.join(self.model_dir, 'flow.pt'),
            os.path.join(self.model_dir, 'hift.pt'),
        )

    def list_available_spks(self) -> List[str]:
        return list(self.frontend.spk2info.keys())

    def add_zero_shot_spk(self, prompt_text: str, prompt_wav: str, zero_shot_spk_id: str) -> bool:
        if zero_shot_spk_id == '':
            raise ValueError('do not use empty zero_shot_spk_id')
        model_input = self.frontend.frontend_zero_shot('', prompt_text, prompt_wav, self.sample_rate, '')
        del model_input['text']
        del model_input['text_len']
        self.frontend.spk2info[zero_shot_spk_id] = model_input
        return True

    def save_spkinfo(self) -> None:
        torch.save(self.frontend.spk2info, os.path.join(self.model_dir, 'spk2info.pt'))

    def _run_tts(self, model_input: Dict, stream: bool, speed: float) -> Iterable[Dict]:
        start_time = time.time()
        for model_output in self.model.tts(**model_input, stream=stream, speed=speed):
            speech_len = model_output['tts_speech'].shape[1] / self.sample_rate
            logging.info('yield speech len %s, rtf %s', speech_len, (time.time() - start_time) / speech_len)
            yield model_output
            start_time = time.time()

    def _run_split_tts(
        self,
        tts_text: str,
        frontend_builder,
        *,
        stream: bool,
        speed: float,
        text_frontend: bool,
    ) -> Iterable[Dict]:
        for text_item in self.frontend.text_normalize(tts_text, split=True, text_frontend=text_frontend):
            model_input = frontend_builder(text_item)
            logging.info('synthesis text %s', text_item)
            yield from self._run_tts(model_input, stream=stream, speed=speed)

    def inference_sft(
        self,
        tts_text: str,
        spk_id: str,
        *,
        stream: bool = False,
        speed: float = 1.0,
        text_frontend: bool = True,
    ) -> Iterable[Dict]:
        yield from self._run_split_tts(
            tts_text,
            lambda text_item: self.frontend.frontend_sft(text_item, spk_id),
            stream=stream,
            speed=speed,
            text_frontend=text_frontend,
        )

    def inference_zero_shot(
        self,
        tts_text: str,
        prompt_text: str,
        prompt_wav: str,
        *,
        zero_shot_spk_id: str = '',
        stream: bool = False,
        speed: float = 1.0,
        text_frontend: bool = True,
    ) -> Iterable[Dict]:
        prompt_text = self.frontend.text_normalize(prompt_text, split=False, text_frontend=text_frontend)
        for text_item in self.frontend.text_normalize(tts_text, split=True, text_frontend=text_frontend):
            if len(text_item) < 0.5 * len(prompt_text):
                logging.warning(
                    'synthesis text %s too short than prompt text %s, this may lead to bad performance',
                    text_item,
                    prompt_text,
                )
            model_input = self.frontend.frontend_zero_shot(
                text_item,
                prompt_text,
                prompt_wav,
                self.sample_rate,
                zero_shot_spk_id,
            )
            logging.info('synthesis text %s', text_item)
            yield from self._run_tts(model_input, stream=stream, speed=speed)

    def inference_cross_lingual(
        self,
        tts_text: str,
        prompt_wav: str,
        *,
        zero_shot_spk_id: str = '',
        stream: bool = False,
        speed: float = 1.0,
        text_frontend: bool = True,
    ) -> Iterable[Dict]:
        yield from self._run_split_tts(
            tts_text,
            lambda text_item: self.frontend.frontend_cross_lingual(
                text_item,
                prompt_wav,
                self.sample_rate,
                zero_shot_spk_id,
            ),
            stream=stream,
            speed=speed,
            text_frontend=text_frontend,
        )

    def inference_instruct(
        self,
        tts_text: str,
        spk_id: str,
        instruct_text: str,
        *,
        stream: bool = False,
        speed: float = 1.0,
        text_frontend: bool = True,
    ) -> Iterable[Dict]:
        raise RuntimeError(
            'mode=instruct is only implemented for CosyVoice 1.x models, but current model is CosyVoice3.'
        )

    def inference_instruct2(
        self,
        tts_text: str,
        instruct_text: str,
        prompt_wav: str,
        *,
        zero_shot_spk_id: str = '',
        stream: bool = False,
        speed: float = 1.0,
        text_frontend: bool = True,
    ) -> Iterable[Dict]:
        yield from self._run_split_tts(
            tts_text,
            lambda text_item: self.frontend.frontend_instruct2(
                text_item,
                instruct_text,
                prompt_wav,
                self.sample_rate,
                zero_shot_spk_id,
            ),
            stream=stream,
            speed=speed,
            text_frontend=text_frontend,
        )

    def inference_vc(
        self,
        source_wav: str,
        prompt_wav: str,
        *,
        stream: bool = False,
        speed: float = 1.0,
    ) -> Iterable[Dict]:
        model_input = self.frontend.frontend_vc(source_wav, prompt_wav, self.sample_rate)
        yield from self._run_tts(model_input, stream=stream, speed=speed)
