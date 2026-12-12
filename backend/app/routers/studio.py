"""Account-gated bridge to the private Wan Video Studio service."""
import os
import re
from datetime import timedelta
from typing import Literal
from urllib.parse import unquote, urlsplit

import httpx
import jwt
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.db import get_db
from app.core.deps import consented_user
from app.core.errors import APIError
from app.core.security import utcnow
from app.models import User
from app.services.quota import quota_gate

router = APIRouter(prefix='/api/v1/studio')
MAX_IMAGE = 10 * 1024 * 1024
FORMATS = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/bmp': 'bmp'}
Action = Literal['idle', 'happy', 'sad', 'sick', 'crouch', 'look_left', 'look_right', 'groom', 'sleep']
NO_STORE = {'Cache-Control': 'no-store'}


class SubmitVideo(BaseModel):
    portrait: str = Field(max_length=2048)
    action: Action


class Job(BaseModel):
    job: str = Field(max_length=2048)


class Asset(BaseModel):
    kind: Literal['portrait', 'video']
    id: str = Field(max_length=2048)


def studio_client():
    url = os.environ.get('WAN_STUDIO_URL', '').strip()
    password = os.environ.get('WAN_STUDIO_PASSWORD', '')
    try:
        parsed = urlsplit(url)
        parsed.port  # Reject malformed ports before constructing the client.
    except ValueError:
        parsed = urlsplit('')
    if (not password or not parsed.hostname or parsed.username is not None or parsed.query or parsed.fragment
            or parsed.scheme not in ('http', 'https')
            or (parsed.scheme == 'http' and parsed.hostname not in ('localhost', '127.0.0.1', '::1'))):
        raise APIError(503, 'STUDIO_UNAVAILABLE', '动作工作台服务尚未配置，请稍后再试。')
    return httpx.Client(base_url=url, auth=('studio', password), headers={'X-Studio-Request': '1'},
                        timeout=httpx.Timeout(250, connect=5), trust_env=False)


def upstream(client, method, path, *, stream=False, **kwargs):
    try:
        response = client.send(client.build_request(method, path, **kwargs), stream=stream)
        if response.is_success:
            return response
    except httpx.RequestError as exc:
        message = ('未收到生成确认，任务可能已被受理，请勿立即重复提交。' if method == 'POST'
                   else '暂时无法连接动作工作台，请稍后继续查询。')
        raise APIError(504, 'STUDIO_TIMEOUT', message) from exc
    response.close()
    if response.status_code == 404:
        raise APIError(404, 'STUDIO_NOT_FOUND', '未找到该作品或任务，可能已过期。')
    try:
        status, detail = response.status_code, response.json().get('detail')
    except (ValueError, AttributeError, httpx.ResponseNotRead):
        status, detail = response.status_code, None
    if status in (400, 413, 503, 504) and isinstance(detail, str):
        raise APIError(status, 'STUDIO_ERROR', detail)
    message = ('动作工作台未确认生成结果，请勿立即重复提交。' if method == 'POST'
               else '动作工作台暂时无法完成请求，请稍后再试。')
    raise APIError(502, 'STUDIO_ERROR', message)


def handle(request, owner, kind, value):
    return jwt.encode({'sub': str(owner), 'iss': 'rongxing-studio', 'kind': kind, 'ref': value,
                       'exp': utcnow() + timedelta(days=30)}, request.app.state.jwt_secret, algorithm='HS256')


def owned_ref(request, owner, kind, token):
    try:
        claims = jwt.decode(token, request.app.state.jwt_secret, algorithms=['HS256'], issuer='rongxing-studio',
                            subject=str(owner), options={'require': ['exp', 'sub', 'iss']})
        value = claims.get('ref')
        pattern = r'[0-9a-f]{24}' if kind == 'portrait' else r'[A-Za-z0-9_.-]{1,512}'
        if claims.get('kind') == kind and isinstance(value, str) and re.fullmatch(pattern, value) and value not in ('.', '..'):
            return value
    except jwt.InvalidTokenError:
        pass
    raise APIError(404, 'STUDIO_NOT_FOUND', '未找到该作品或任务，可能已过期。')


def studio_json(client, method, path, **kwargs):
    try:
        result = upstream(client, method, path, **kwargs).json()
        if isinstance(result, dict):
            return result
    except ValueError:
        pass
    raise APIError(502, 'STUDIO_ERROR', '动作工作台返回了无效结果。')


@router.get('')
def available(response: Response, user: User = Depends(consented_user)):
    with studio_client():
        response.headers.update(NO_STORE)
        return {'owner': user.id}


@router.post('/portrait')
async def portrait(request: Request, response: Response, user: User = Depends(consented_user), db: Session = Depends(get_db)):
    mime = request.headers.get('content-type', '').split(';', 1)[0].lower()
    if mime not in FORMATS:
        raise APIError(400, 'STUDIO_IMAGE', '请选择 JPG、PNG、WebP 或 BMP 照片。')
    description = unquote(request.headers.get('x-studio-description', '')).strip()
    if len(description) > 200:
        raise APIError(400, 'STUDIO_DESCRIPTION', '补充描述不能超过 200 字。')
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_IMAGE:
            raise APIError(413, 'STUDIO_IMAGE', '照片不能超过 10 MB。')
        data.extend(chunk)
    if not data:
        raise APIError(400, 'STUDIO_IMAGE', '请先选择照片。')

    def submit():
        with studio_client() as client:
            quota_gate(db, user.id, 'studio_gen')
            # Reserve before a paid request; a lost upstream response may still be billable.
            db.commit()
            return studio_json(client, 'POST', '/api/portrait', data={'description': description},
                               files={'image': ('pet.' + FORMATS[mime], bytes(data), mime)})

    owner = user.id
    result = await run_in_threadpool(submit)
    ref = result.get('image_id')
    if not isinstance(ref, str) or not re.fullmatch(r'[0-9a-f]{24}', ref):
        raise APIError(502, 'STUDIO_ERROR', '未收到有效形象，请稍后再试。')
    response.headers.update(NO_STORE)
    return {'portrait': handle(request, owner, 'portrait', ref)}


@router.post('/jobs', status_code=202)
def submit_job(data: SubmitVideo, request: Request, response: Response, user: User = Depends(consented_user),
               db: Session = Depends(get_db)):
    owner = user.id
    ref = owned_ref(request, owner, 'portrait', data.portrait)
    with studio_client() as client:
        image = upstream(client, 'GET', f'/api/portraits/{ref}/image')
        if image.headers.get('content-type') != 'image/png' or not 0 < len(image.content) <= MAX_IMAGE:
            raise APIError(502, 'STUDIO_ERROR', '无法读取生成的形象，请先重新生成形象。')
        quota_gate(db, owner, 'studio_gen')
        db.commit()
        result = studio_json(client, 'POST', '/api/jobs', data={'action': data.action},
                             files={'image': ('portrait.png', image.content, 'image/png')})
    token = result.get('token')
    if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_.-]{1,512}', token) or token in ('.', '..'):
        raise APIError(502, 'STUDIO_ERROR', '未收到有效视频任务，请勿立即重复提交。')
    response.headers.update(NO_STORE)
    return {'job': handle(request, owner, 'video', token)}


@router.post('/jobs/status')
def job_status(data: Job, request: Request, response: Response, user: User = Depends(consented_user)):
    ref = owned_ref(request, user.id, 'video', data.job)
    with studio_client() as client:
        result = studio_json(client, 'GET', f'/api/jobs/{ref}')
    status = result.get('status')
    response.headers.update(NO_STORE)
    if status in ('PENDING', 'RUNNING'):
        return {'status': status}
    if status in ('FAILED', 'CANCELED', 'UNKNOWN'):
        return {'status': status, 'detail': result.get('detail') or '视频未能生成，请稍后重试。'}
    if status == 'SUCCEEDED' and result.get('video_url') == f'/api/jobs/{ref}/video':
        return {'status': status}
    raise APIError(502, 'STUDIO_ERROR', '视频暂未能保存到工作台，请稍后继续查询。')


@router.post('/asset')
def asset(data: Asset, request: Request, user: User = Depends(consented_user)):
    ref = owned_ref(request, user.id, data.kind, data.id)
    path, mime = (f'/api/portraits/{ref}/image', 'image/png') if data.kind == 'portrait' else (f'/api/jobs/{ref}/video', 'video/mp4')
    client = studio_client()
    try:
        source = upstream(client, 'GET', path, stream=True)
        if source.headers.get('content-type') != mime:
            source.close()
            raise APIError(502, 'STUDIO_ERROR', '工作台返回的文件类型不正确。')
    except Exception:
        client.close()
        raise

    def chunks():
        try:
            yield from source.iter_bytes()
        finally:
            source.close()
            client.close()

    return StreamingResponse(chunks(), media_type=mime, headers={**NO_STORE, 'X-Content-Type-Options': 'nosniff'})
