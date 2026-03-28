import os
import sys


def get_repo_root() -> str:
    return os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))


def bootstrap_repo_imports() -> str:
    repo_root = get_repo_root()
    matcha_tts_dir = os.path.join(repo_root, 'third_party', 'Matcha-TTS')
    for path in (repo_root, matcha_tts_dir):
        if path not in sys.path:
            sys.path.append(path)
    return repo_root

