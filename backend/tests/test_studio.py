import unittest
from unittest.mock import patch

import httpx
from sqlalchemy.orm import Session

from app.services.identity import create_email_account, verify_email
from test_auth_api import AuthAPIFixture


class StudioTests(AuthAPIFixture, unittest.TestCase):
    root = '/api/v1/studio'

    def setUp(self):
        super().setUp()
        config = patch.dict('os.environ', {'WAN_STUDIO_URL': 'http://127.0.0.1:5050',
                                          'WAN_STUDIO_PASSWORD': 'test-studio-password', 'QUOTA_STUDIO': '2'})
        config.start()
        self.addCleanup(config.stop)
        self.owner = self.sign_in(self.email)
        with Session(self.engine) as db, db.begin():
            verify_email(db, create_email_account(db, 'other@example.com', self.password, self.now), self.now)
        self.other = self.sign_in('other@example.com', consent=True)

    def sign_in(self, email, consent=False):
        headers = {'Authorization': f"Bearer {self.login(email).json()['access_token']}"}
        if consent:
            self.consent(headers)
        return headers

    def consent(self, headers):
        self.client.post('/api/v1/consents', headers=headers, json={'privacy': 'p1', 'terms': 't1'}).raise_for_status()

    def portrait(self, headers, content=b'input', mime='image/png', description=''):
        return self.client.post(self.root + '/portrait',
                                content=content, headers={**headers, 'Content-Type': mime, 'X-Studio-Description': description})

    @patch('app.routers.studio.httpx.HTTPTransport.handle_request')
    def test_workflow_is_account_scoped_and_quota_limited(self, upstream):
        states = iter(['PENDING', 'RUNNING', 'SUCCEEDED'])

        def studio(request, **_):
            self.assertNotIn('Bearer ', request.headers.get('Authorization', ''))
            self.assertTrue(request.headers.get('Authorization', '').startswith('Basic '))
            path = request.url.path
            if path == '/api/portrait':
                self.assertIn(b'input', request.read())
                self.assertIn('蓝眼'.encode(), request.read())
                return httpx.Response(200, json={'image_id': 'a' * 24, 'image': 'not returned to clients'})
            if path == '/api/portraits/' + 'a' * 24 + '/image':
                return httpx.Response(200, content=b'portrait', headers={'Content-Type': 'image/png'})
            if path == '/api/jobs':
                self.assertIn(b'portrait', request.read())
                self.assertIn(b'look_left', request.read())
                return httpx.Response(202, json={'token': 'studio-token'})
            if path == '/api/jobs/studio-token':
                return httpx.Response(200, json={'status': next(states), 'video_url': path + '/video'})
            if path == '/api/jobs/studio-token/video':
                return httpx.Response(200, content=b'video', headers={'Content-Type': 'video/mp4'})
            self.fail(f'Unexpected upstream request: {path}')

        upstream.side_effect = studio
        self.assertEqual(self.client.get(self.root).status_code, 401)
        self.assertEqual(self.portrait(self.owner).status_code, 403)
        upstream.assert_not_called()
        self.consent(self.owner)
        self.assertIsInstance(self.client.get(self.root, headers=self.owner).raise_for_status().json()['owner'], int)
        self.assertEqual(self.client.post(self.root + '/jobs', headers=self.owner,
                                          json={'portrait': 'fake', 'action': 'look_left'}).status_code, 404)
        portrait = self.portrait(self.owner, description='%E8%93%9D%E7%9C%BC').raise_for_status().json()['portrait']
        job_body = {'portrait': portrait, 'action': 'look_left'}
        self.assertEqual(self.client.post(self.root + '/jobs', headers=self.other, json=job_body).status_code, 404)
        job = self.client.post(self.root + '/jobs', headers=self.owner, json=job_body).raise_for_status().json()['job']
        for path, body in [('/jobs/status', {'job': job}), ('/asset', {'kind': 'video', 'id': job}),
                           ('/asset', {'kind': 'portrait', 'id': portrait})]:
            self.assertEqual(self.client.post(self.root + path, headers=self.other, json=body).status_code, 404)
        for state in ('PENDING', 'RUNNING', 'SUCCEEDED'):
            status = self.client.post(self.root + '/jobs/status', headers=self.owner, json={'job': job})
            self.assertEqual(status.json(), {'status': state})
        for kind, handle in [('portrait', portrait), ('video', job)]:
            asset = self.client.post(self.root + '/asset', headers=self.owner, json={'kind': kind, 'id': handle})
            self.assertEqual(asset.content, kind.encode())
            self.assertEqual(asset.headers['Cache-Control'], 'no-store')
        self.assertEqual(self.portrait(self.owner).status_code, 429)
        self.assertEqual(upstream.call_count, 8)

    @patch('app.routers.studio.httpx.HTTPTransport.handle_request')
    def test_groom_and_sleep_actions_are_forwarded(self, upstream):
        self.consent(self.owner)
        with patch.dict('os.environ', {'QUOTA_STUDIO': '3'}):
            upstream.return_value = httpx.Response(200, json={'image_id': 'a' * 24})
            portrait = self.portrait(self.owner).raise_for_status().json()['portrait']
            for action in ('groom', 'sleep'):
                with self.subTest(action=action):
                    upstream.side_effect = [
                        httpx.Response(200, content=b'portrait', headers={'Content-Type': 'image/png'}),
                        httpx.Response(202, json={'token': 'studio-token'}),
                    ]
                    response = self.client.post(self.root + '/jobs', headers=self.owner,
                                                json={'portrait': portrait, 'action': action})
                    self.assertEqual(response.status_code, 202, response.text)
                    request = upstream.call_args.args[0]
                    self.assertEqual(request.url.path, '/api/jobs')
                    self.assertIn(f'name="action"\r\n\r\n{action}\r\n'.encode(), request.read())

    @patch('app.routers.studio.httpx.HTTPTransport.handle_request')
    def test_unconfigured_gateway_does_not_contact_upstream(self, upstream):
        self.consent(self.owner)
        with patch.dict('os.environ', {'WAN_STUDIO_PASSWORD': ''}):
            response = self.portrait(self.owner)
        self.assertEqual(response.status_code, 503)
        upstream.assert_not_called()

    @patch('app.routers.studio.httpx.HTTPTransport.handle_request')
    def test_ambiguous_submission_consumes_quota_and_does_not_retry(self, upstream):
        self.consent(self.owner)
        upstream.side_effect = httpx.ReadTimeout('mock timeout')
        self.assertEqual(self.portrait(self.owner).status_code, 504)
        self.assertEqual(self.portrait(self.owner).status_code, 504)
        self.assertEqual(self.portrait(self.owner).status_code, 429)
        self.assertEqual(upstream.call_count, 2)

    @patch('app.routers.studio.httpx.HTTPTransport.handle_request')
    def test_invalid_upload_does_not_use_quota_or_contact_upstream(self, upstream):
        self.consent(self.owner)
        self.assertEqual(self.portrait(self.owner, mime='text/plain').status_code, 400)
        self.assertEqual(self.portrait(self.owner, content=b'').status_code, 400)
        self.assertEqual(self.portrait(self.owner, content=b'x' * (10 * 1024 * 1024 + 1)).status_code, 413)
        self.assertEqual(self.portrait(self.owner, description='x' * 201).status_code, 400)
        upstream.assert_not_called()
        self.assertEqual(self.client.get('/api/v1/quota', headers=self.owner).json()['metrics']['studio_gen']['used'], 0)
