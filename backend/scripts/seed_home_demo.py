'''Seed the home-screen demo (login `test` / `test123`, pet 小花, one real 2.5D clip).

The API does this on startup in local runs; this CLI exists for one-off resets:

    python -m scripts.seed_home_demo [--video path/to/clip.mp4]

Idempotent: user, pet and task are reused, the stored clip is replaced.
'''
from __future__ import annotations

import argparse
from pathlib import Path

from app.core.config import Settings
from app.services.home_demo import DEFAULT_IDENTIFIER, DEFAULT_PASSWORD, bootstrap, video_path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--identifier', default=DEFAULT_IDENTIFIER)
    parser.add_argument('--password', default=DEFAULT_PASSWORD)
    parser.add_argument('--video', type=Path, default=None,
                        help='AI-generated 2.5D clip used as the home-screen idle loop')
    args = parser.parse_args()

    path = video_path(args.video)
    if not path.is_file():
        raise SystemExit(f'video not found: {path}')
    summary = bootstrap(Settings.from_env(), path)
    for line in summary.lines():
        print(line)


if __name__ == '__main__':
    main()
