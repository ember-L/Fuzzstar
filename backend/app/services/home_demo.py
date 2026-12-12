'''Local demo bootstrap: the `test` login, a pet 小花, and one real 2.5D idle clip.

Why this exists: `/auth/register` refuses this account (identifier is not an e-mail,
`test123` is shorter than the 8-character policy), and the batch avatar pipeline has
no generated clips for a fresh pet, so the home screen would have nothing to play.
Both facts are local-development trade-offs, so the seed writes the rows directly.

Called automatically from the app lifespan in local runs (see `SEED_HOME_DEMO`) and
from `python -m scripts.seed_home_demo`. Every step is idempotent: the user, pet and
task are reused, and the stored clip is replaced in place.
'''
from __future__ import annotations

import asyncio
import hashlib
import os
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.core.config import BACKEND_ROOT, Settings
from app.core.security import utcnow
from app.models import Pet, Task, User, UserCredential
from app.services.avatars import S3Assets
from app.services.consents import grant_consent, latest_consents
from app.services.identity import password_hasher
from app.services.pets import PetInput, create_pet

REPO_ROOT = BACKEND_ROOT.parent
DEFAULT_VIDEO = REPO_ROOT / 'docs' / 'assets' / 'home-demo-idle.mp4'
DEFAULT_IDENTIFIER = 'test'
DEFAULT_PASSWORD = 'test123'
DEFAULT_NICKNAME = '小花的铲屎官'
DEFAULT_PET_NAME = '小花'


@dataclass(frozen=True)
class DemoSummary:
    identifier: str
    password: str
    user_id: int
    nickname: str
    pet_id: int
    pet_name: str
    task_id: str
    clip_key: str
    clip_version: str
    clip_bytes: int

    def lines(self) -> list[str]:
        return [
            f'login: {self.identifier} / {self.password}',
            f'user:  {self.user_id} {self.nickname}',
            f'pet:   {self.pet_id} {self.pet_name}',
            f'task:  {self.task_id}',
            f'clip:  {self.clip_key} @ {self.clip_version} ({self.clip_bytes} bytes)',
        ]


def video_path(explicit: Path | None = None) -> Path:
    '''Resolve the demo clip: explicit argument, then SEED_HOME_DEMO_VIDEO, then the repo copy.'''
    if explicit is not None:
        return explicit if explicit.is_absolute() else REPO_ROOT / explicit
    from_env = os.environ.get('SEED_HOME_DEMO_VIDEO')
    if from_env:
        path = Path(from_env).expanduser()
        return path if path.is_absolute() else REPO_ROOT / path
    return DEFAULT_VIDEO


def _ensure_user(session: Session, identifier: str, password: str, nickname: str, now: datetime) -> User:
    '''Create or refresh the demo credential, returning its active user.'''
    credential = session.scalar(select(UserCredential).where(
        UserCredential.type == 'email', UserCredential.identifier == identifier,
    ))
    if credential is None:
        user = User(nickname=nickname, status='active')
        session.add(user)
        session.flush()
        credential = UserCredential(user_id=user.id, type='email', identifier=identifier,
                                    secret_hash=password_hasher.hash(password), verified_at=now)
        session.add(credential)
        session.flush()
        return user
    credential.secret_hash = password_hasher.hash(password)
    credential.verified_at = credential.verified_at or now
    credential.verification_hash = None
    credential.verification_expires_at = None
    user = session.get(User, credential.user_id)
    if user is None:
        raise RuntimeError('demo credential points to a missing user')
    if user.status != 'active':
        raise RuntimeError(f'demo user is {user.status!r}, expected active')
    return user


def _ensure_consents(session: Session, user: User, settings: Settings) -> None:
    versions = settings.policy_versions
    if not all(versions.values()):
        raise RuntimeError('PRIVACY_VERSION and TERMS_VERSION must be configured in backend/.env')
    current = latest_consents(session, user.id)
    for kind, version in versions.items():
        record = current.get(kind)
        if record is None or not record.granted or record.version != version:
            grant_consent(session, user.id, kind, version, True)
    if 'training' not in current:
        grant_consent(session, user.id, 'training', versions['privacy'], False)


def _ensure_pet(session: Session, user: User, name: str) -> Pet:
    pet = session.scalar(select(Pet).where(
        Pet.user_id == user.id, Pet.name == name, Pet.status == 'active',
    ))
    if pet is not None:
        if pet.body_type != 'standard':
            pet.body_type = 'standard'
        return pet
    return create_pet(session, user.id, PetInput(
        name=name,
        species='cat',
        breed='中华田园猫',
        sex='female',
        birth_date=date(2023, 5, 20),
        neutered=True,
        body_type='standard',
    ))


async def _store_clip(assets: S3Assets, pet_id: int, task_id: str, data: bytes) -> tuple[str, str]:
    key = f'avatars/{pet_id}/{task_id}/idle.mp4'
    version = await assets.write(key, data, 'video/mp4')
    return key, version


def ensure_home_demo(settings: Settings, assets: S3Assets, session: Session, video: Path,
                     *, identifier: str = DEFAULT_IDENTIFIER, password: str = DEFAULT_PASSWORD,
                     nickname: str = DEFAULT_NICKNAME, pet_name: str = DEFAULT_PET_NAME) -> DemoSummary:
    '''Write (or refresh) the demo login, pet and idle clip inside an open session.'''
    data = video.read_bytes()
    now = utcnow()
    user = _ensure_user(session, identifier, password, nickname, now)
    _ensure_consents(session, user, settings)
    pet = _ensure_pet(session, user, pet_name)
    session.flush()

    request_key = f'home-demo-idle:{pet.id}'
    task = session.scalar(select(Task).where(Task.request_key == request_key))
    if task is None:
        task = Task(id=uuid.uuid4().hex, pet_id=pet.id, type='avatar_batch', status='pending',
                    request_key=request_key, payload={}, attempts=0)
        session.add(task)
        session.flush()

    digest = hashlib.sha256(data).hexdigest()
    clips = (task.result or {}).get('clips') or {}
    ready = clips.get('idle') or {}
    if (task.status == 'succeeded' and ready.get('status') == 'ready' and ready.get('key')
            and (task.payload or {}).get('sha256') == digest):
        # 同一条片子已在桶里：跳过重传，保留 version_id 以命中客户端缓存
        session.commit()
        return DemoSummary(identifier=identifier, password=password, user_id=user.id,
                           nickname=user.nickname, pet_id=pet.id, pet_name=pet.name,
                           task_id=task.id, clip_key=ready['key'],
                           clip_version=ready.get('version_id') or '', clip_bytes=len(data))

    key, version = asyncio.run(_store_clip(assets, pet.id, task.id, data))
    task.status = 'succeeded'
    task.payload = {'source': 'home_demo', 'video': str(video), 'sha256': digest}
    task.result = {
        'base_image': None,
        'clips': {'idle': {'status': 'ready', 'key': key, 'version_id': version}},
        'ready_count': 1,
        'usable': True,
    }
    task.lease_until = None
    task.updated_at = now
    session.commit()
    return DemoSummary(identifier=identifier, password=password, user_id=user.id, nickname=user.nickname,
                       pet_id=pet.id, pet_name=pet.name, task_id=task.id, clip_key=key,
                       clip_version=version, clip_bytes=len(data))


def bootstrap(settings: Settings, video: Path | None = None) -> DemoSummary:
    '''Startup entry point: own engine, skip quietly when storage or the clip is missing.'''
    path = video_path(video)
    if not path.is_file():
        raise FileNotFoundError(f'demo clip not found: {path}')
    assets = S3Assets.from_env()
    if assets is None:
        raise RuntimeError('MEDIA_S3_* is not configured; the home screen needs object storage')
    engine = create_engine(settings.database_url)
    try:
        with Session(engine) as session:
            return ensure_home_demo(settings, assets, session, path)
    finally:
        engine.dispose()
