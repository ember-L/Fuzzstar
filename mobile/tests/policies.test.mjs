import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { agreementVersions, policyDocuments } from '../src/features/account/policies.ts';

const required = { privacy: policyDocuments.privacy.version, terms: policyDocuments.terms.version };
const links = { privacy: 'https://example.com/privacy', terms: 'https://example.com/terms' };

test('agreement records only the versions available to read in the app', () => {
  assert.deepEqual(agreementVersions({ required, links, granted: false }), required);
  for (const kind of ['privacy', 'terms']) {
    assert.equal(agreementVersions({ required: { ...required, [kind]: 'future' }, links, granted: false }), undefined);
    assert.equal(agreementVersions({ required: { ...required, [kind]: kind === 'privacy' ? 'p1' : 't1' }, links, granted: false }), undefined);
    assert.equal(agreementVersions({ required, links: { ...links, [kind]: '' }, granted: false }), undefined);
  }
  assert.equal(agreementVersions({ required, links, granted: true }), undefined);
  assert.equal(agreementVersions(undefined), undefined);
});

test('local setup requires the bundled draft, not previously accepted placeholder versions', () => {
  const env = readFileSync(new URL('../../backend/.env.example', import.meta.url), 'utf8');
  assert.equal(env.match(/^PRIVACY_VERSION=(.*)$/m)?.[1], required.privacy);
  assert.equal(env.match(/^TERMS_VERSION=(.*)$/m)?.[1], required.terms);
});
