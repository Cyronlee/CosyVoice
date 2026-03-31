import argparse
import json
import sys
import traceback

from .service import RuntimeService


class JsonLineWorker:
    def __init__(self, model_dir: str | None = None):
        self.runtime = RuntimeService()
        if model_dir:
            self.runtime.load_model(model_dir)

    def handle(self, request: dict) -> dict:
        request_id = request.get('id')
        method = request.get('method')
        params = request.get('params', {})

        if method == 'ping':
            return {'id': request_id, 'ok': True, 'result': {'pong': True}}
        if method == 'status':
            return {'id': request_id, 'ok': True, 'result': self.runtime.status()}
        if method == 'list_speakers':
            return {'id': request_id, 'ok': True, 'result': self.runtime.list_speakers()}
        if method == 'load_model':
            return {'id': request_id, 'ok': True, 'result': self.runtime.load_model(params['model_dir'])}
        if method == 'infer_sft':
            return {'id': request_id, 'ok': True, 'result': self.runtime.infer_sft(**params)}
        if method == 'infer_zero_shot':
            return {'id': request_id, 'ok': True, 'result': self.runtime.infer_zero_shot(**params)}
        if method == 'infer_cross_lingual':
            return {'id': request_id, 'ok': True, 'result': self.runtime.infer_cross_lingual(**params)}
        if method == 'infer_instruct':
            return {'id': request_id, 'ok': True, 'result': self.runtime.infer_instruct(**params)}
        if method == 'infer_instruct2':
            return {'id': request_id, 'ok': True, 'result': self.runtime.infer_instruct2(**params)}
        if method == 'infer_vc':
            return {'id': request_id, 'ok': True, 'result': self.runtime.infer_vc(**params)}
        if method == 'shutdown':
            return {'id': request_id, 'ok': True, 'result': {'shutdown': True}}

        raise ValueError(f'unknown method: {method}')

    def loop(self):
        for raw_line in sys.stdin:
            raw_line = raw_line.strip()
            if not raw_line:
                continue
            request_id = None
            try:
                request = json.loads(raw_line)
                request_id = request.get('id')
                response = self.handle(request)
                print(json.dumps(response, ensure_ascii=False), flush=True)
                if request.get('method') == 'shutdown':
                    break
            except Exception as exc:
                response = {
                    'id': request_id,
                    'ok': False,
                    'error': {
                        'type': exc.__class__.__name__,
                        'message': str(exc),
                        'traceback': traceback.format_exc(),
                    },
                }
                print(json.dumps(response, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description='Persistent CosyVoice desktop runtime worker.')
    parser.add_argument('--model-dir', default=None, help='Optional model to preload at startup.')
    args = parser.parse_args()
    worker = JsonLineWorker(model_dir=args.model_dir)
    worker.loop()


if __name__ == '__main__':
    main()
