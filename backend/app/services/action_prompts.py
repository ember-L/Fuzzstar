"""九条分身动作提示词。真源 shared/action-prompts.json：后端与 wan-video-studio 共用一份，避免两份漂移。"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
PROMPTS_PATH = REPO_ROOT / 'shared' / 'action-prompts.json'
ACTIONS = ('idle', 'happy', 'sad', 'sick', 'crouch', 'sleep', 'groom', 'look_left', 'look_right')


def load(path: Path | None = None) -> dict:
    source = Path(path or PROMPTS_PATH)
    data = json.loads(source.read_text(encoding='utf-8'))
    if not isinstance(data, dict):
        raise RuntimeError('action prompts must be a mapping')
    for key in ('identity', 'negative'):
        if not isinstance(data.get(key), str) or not data[key].strip():
            raise RuntimeError(f'action prompts need a non-empty {key}')
    actions = data.get('actions')
    if not isinstance(actions, dict) or set(actions) != set(ACTIONS):
        raise RuntimeError('action prompts must declare exactly the nine supported actions')
    for name, entry in actions.items():
        if not isinstance(entry, dict) or not isinstance(entry.get('prompt'), str) or not entry['prompt'].strip():
            raise RuntimeError(f'action prompt for {name} must be a non-empty string')
    return data


@lru_cache(maxsize=1)
def prompts() -> dict:
    """Composed prompts: 与工作台一致地拼接 IDENTITY + 单条动作说明。"""
    data = load()
    return {'identity': data['identity'], 'negative': data['negative'],
            'actions': {name: data['identity'] + data['actions'][name]['prompt'] for name in ACTIONS}}
