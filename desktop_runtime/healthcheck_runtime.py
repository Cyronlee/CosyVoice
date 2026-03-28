import argparse
import json
import os
import selectors
import subprocess
import sys
import tempfile
from typing import Any, Dict, List


def _default_repo_root() -> str:
    return os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def _run_command(
    *,
    label: str,
    command: List[str],
    cwd: str | None = None,
    timeout: int = 1800,
) -> Dict[str, Any]:
    result = subprocess.run(
        command,
        cwd=cwd,
        text=True,
        capture_output=True,
        timeout=timeout,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(
            f'{label} failed with exit code {result.returncode}\n'
            f'command: {" ".join(command)}\n'
            f'stdout:\n{result.stdout}\n'
            f'stderr:\n{result.stderr}'
        )
    return {
        'label': label,
        'command': command,
        'stdout': result.stdout.strip(),
        'stderr': result.stderr.strip(),
    }


def _worker_roundtrip(
    *,
    python_executable: str,
    repo_root: str,
    model_dir: str,
    prompt_wav: str,
    output_path: str,
    timeout: int,
) -> Dict[str, Any]:
    worker_cmd = [
        python_executable,
        os.path.join(repo_root, 'desktop_runtime', 'run_worker.py'),
        '--model-dir',
        model_dir,
    ]
    stderr_file = tempfile.NamedTemporaryFile(prefix='desktop-runtime-worker-', suffix='.log', delete=False)
    stderr_path = stderr_file.name
    stderr_file.close()
    process = None

    try:
        with open(stderr_path, 'w', encoding='utf-8') as stderr_handle:
            process = subprocess.Popen(
                worker_cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=stderr_handle,
                text=True,
                bufsize=1,
            )

            def send_request(request: Dict[str, Any]) -> Dict[str, Any]:
                assert process is not None
                assert process.stdin is not None
                assert process.stdout is not None

                process.stdin.write(json.dumps(request, ensure_ascii=False) + '\n')
                process.stdin.flush()

                selector = selectors.DefaultSelector()
                selector.register(process.stdout, selectors.EVENT_READ)
                events = selector.select(timeout)
                selector.close()
                if not events:
                    raise RuntimeError(f'timed out waiting for worker response to {request["method"]}')

                raw_line = process.stdout.readline()
                if not raw_line:
                    raise RuntimeError(f'worker exited before responding to {request["method"]}')

                response = json.loads(raw_line)
                if not response.get('ok'):
                    raise RuntimeError(
                        f'worker request {request["method"]} failed: {json.dumps(response, ensure_ascii=False)}'
                    )
                return response

            ping_response = send_request({'id': 'ping-1', 'method': 'ping', 'params': {}})
            infer_response = send_request(
                {
                    'id': 'infer-1',
                    'method': 'infer_zero_shot',
                    'params': {
                        'text': '这是打包后 worker 的健康检查音频。',
                        'prompt_text': 'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。',
                        'prompt_wav': prompt_wav,
                        'output_path': output_path,
                    },
                }
            )
            shutdown_response = send_request({'id': 'shutdown-1', 'method': 'shutdown', 'params': {}})

            return_code = process.wait(timeout=timeout)
            if return_code != 0:
                raise RuntimeError(f'worker exited with code {return_code}')

        if not os.path.exists(output_path):
            raise RuntimeError(f'worker output was not created: {output_path}')

        return {
            'label': 'worker mode',
            'command': worker_cmd,
            'ping': ping_response,
            'infer': infer_response,
            'shutdown': shutdown_response,
            'output_path': output_path,
            'output_size': os.path.getsize(output_path),
        }
    finally:
        if process is not None and process.poll() is None:
            process.kill()
            process.wait()

        if os.path.exists(stderr_path) and os.path.getsize(stderr_path) > 0:
            with open(stderr_path, 'r', encoding='utf-8') as handle:
                worker_stderr = handle.read().strip()
            if worker_stderr:
                sys.stderr.write(worker_stderr + '\n')
        if os.path.exists(stderr_path):
            os.remove(stderr_path)


def main() -> None:
    parser = argparse.ArgumentParser(description='Health checks for an unpacked CosyVoice desktop runtime bundle.')
    parser.add_argument('--python', dest='python_executable', required=True, help='Python executable inside the unpacked env')
    parser.add_argument('--repo-root', default=_default_repo_root(), help='Repo snapshot root that contains desktop_runtime/')
    parser.add_argument('--model-dir', required=True, help='External model directory')
    parser.add_argument('--prompt-wav', default=None, help='Prompt wav for zero-shot inference')
    parser.add_argument('--output-dir', default=None, help='Directory for generated health-check outputs')
    parser.add_argument('--timeout', type=int, default=1800, help='Timeout per subprocess call in seconds')
    args = parser.parse_args()

    repo_root = os.path.abspath(args.repo_root)
    prompt_wav = os.path.abspath(args.prompt_wav) if args.prompt_wav else os.path.join(repo_root, 'asset', 'zero_shot_prompt.wav')
    output_dir = (
        os.path.abspath(args.output_dir)
        if args.output_dir
        else os.path.join(repo_root, 'desktop_runtime', 'output', 'packaged_runtime_healthcheck')
    )
    os.makedirs(output_dir, exist_ok=True)

    if not os.path.exists(prompt_wav):
        raise FileNotFoundError(f'prompt wav not found: {prompt_wav}')

    steps: List[Dict[str, Any]] = []

    steps.append(
        _run_command(
            label='python executable',
            command=[
                args.python_executable,
                '-c',
                'import json, sys; print(json.dumps({"executable": sys.executable, "version": sys.version.split()[0]}))',
            ],
            cwd=repo_root,
            timeout=args.timeout,
        )
    )

    import_probe = (
        'import json, os, sys; '
        'repo_root = os.path.abspath(sys.argv[1]); '
        "sys.path.insert(0, os.path.join(repo_root, 'desktop_runtime', 'src')); "
        'from cosyvoice_desktop_runtime.service import RuntimeService; '
        'print(json.dumps({"service_class": RuntimeService.__name__}))'
    )
    steps.append(
        _run_command(
            label='imports',
            command=[args.python_executable, '-c', import_probe, repo_root],
            cwd=repo_root,
            timeout=args.timeout,
        )
    )

    load_probe = (
        'import json, os, sys; '
        'repo_root = os.path.abspath(sys.argv[1]); '
        "sys.path.insert(0, os.path.join(repo_root, 'desktop_runtime', 'src')); "
        'from cosyvoice_desktop_runtime.service import RuntimeService; '
        'runtime = RuntimeService(); '
        'print(json.dumps(runtime.load_model(sys.argv[2]), ensure_ascii=False))'
    )
    steps.append(
        _run_command(
            label='model load',
            command=[args.python_executable, '-c', load_probe, repo_root, os.path.abspath(args.model_dir)],
            cwd=repo_root,
            timeout=args.timeout,
        )
    )

    one_shot_output = os.path.join(output_dir, 'run_once_healthcheck.wav')
    steps.append(
        _run_command(
            label='one-shot inference',
            command=[
                args.python_executable,
                os.path.join(repo_root, 'desktop_runtime', 'run_once.py'),
                '--model-dir',
                os.path.abspath(args.model_dir),
                '--text',
                '这是打包后 one-shot 的健康检查音频。',
                '--prompt-text',
                'You are a helpful assistant.<|endofprompt|>希望你以后能够做的比我还好呦。',
                '--prompt-wav',
                prompt_wav,
                '--output',
                one_shot_output,
            ],
            cwd=repo_root,
            timeout=args.timeout,
        )
    )
    if not os.path.exists(one_shot_output):
        raise RuntimeError(f'one-shot output was not created: {one_shot_output}')

    worker_output = os.path.join(output_dir, 'worker_healthcheck.wav')
    steps.append(
        _worker_roundtrip(
            python_executable=args.python_executable,
            repo_root=repo_root,
            model_dir=os.path.abspath(args.model_dir),
            prompt_wav=prompt_wav,
            output_path=worker_output,
            timeout=args.timeout,
        )
    )

    print(
        json.dumps(
            {
                'ok': True,
                'repo_root': repo_root,
                'python': os.path.abspath(args.python_executable),
                'model_dir': os.path.abspath(args.model_dir),
                'prompt_wav': prompt_wav,
                'output_dir': output_dir,
                'steps': steps,
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == '__main__':
    main()
