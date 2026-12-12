import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { actions, plans, canSave, saveLimit, demoPath } from './src/actions.js';

const base = ['idle', 'happy', 'crouch'];
const extra = ['sad', 'sick', 'look_left', 'look_right', 'sleep', 'groom'];

test('套餐按每只猫可保存的专属动作区分', () => {
  assert.deepEqual(plans.map(({ id }) => id), ['free', 'pro']);
  assert.deepEqual(actions.filter(action => canSave('free', action)).map(({ id }) => id), base);
  assert.deepEqual(actions.filter(action => canSave('pro', action)).map(({ id }) => id), [...base, ...extra]);
  assert.equal(saveLimit('free'), 3);
  assert.equal(saveLimit('pro'), 9);
});

test('七个动作有对应视频和封面，睡觉与舔毛不使用替代视频', () => {
  assert.deepEqual(actions.filter(action => demoPath(action) === null).map(({ id }) => id), ['sleep', 'groom']);
  for (const action of actions.filter(action => action.demo)) {
    const path = demoPath(action);
    assert.equal(path, `assets/rongxing/actions/${action.id}`);
    for (const extension of ['mp4', 'webp']) {
      assert.ok(statSync(new URL(`./public/${path}.${extension}`, import.meta.url)).size > 0);
    }
  }
});
