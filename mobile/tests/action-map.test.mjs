// T07 动作选择引擎（FRD 附录 C / F04-4）。纯函数，Node 可测。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideAction, inClockRange, isActionMap, mapChanged } from '../src/features/avatar/action-map.ts';

const MAP = {
  version: 'am-2026-12-12',
  actions: ['idle', 'happy', 'sad', 'sick', 'crouch', 'sleep', 'groom', 'look_left', 'look_right'],
  priority: ['health', 'chat_emotion', 'interaction', 'ambient', 'idle'],
  rules: [
    { source: 'health', condition: { state: ['observe', 'vet'] }, action: 'sick', one_shot: false },
    { source: 'health', condition: { state: 'urgent' }, action: 'sick', one_shot: false },
    { source: 'chat_emotion', condition: { emotion: 'happy' }, action: 'happy', one_shot: true },
    { source: 'chat_emotion', condition: { emotion: 'relaxed' }, action: 'idle', one_shot: false },
    { source: 'chat_emotion', condition: { emotion: 'annoyed' }, action: 'crouch', one_shot: true },
    { source: 'chat_emotion', condition: { emotion: 'fearful' }, action: 'sad', one_shot: true },
    { source: 'chat_emotion', condition: { emotion: 'painful' }, action: 'sick', one_shot: true },
    { source: 'chat_emotion', condition: { emotion: 'seeking_attention' }, action: ['look_left', 'look_right'], one_shot: true },
    { source: 'interaction', condition: { gesture: 'tap' }, action: 'idle', one_shot: false },
    { source: 'interaction', condition: { gesture: 'long_press' }, action: 'happy', one_shot: true },
    { source: 'ambient', condition: { idle_for_s: 900, clock: '22:00-07:00' }, action: 'sleep', one_shot: false },
    { source: 'ambient', condition: { idle_for_s: 3600 }, action: 'sleep', one_shot: false },
    { source: 'ambient', condition: { idle_for_s: 8, since_ambient_s: 45 }, action: 'groom', one_shot: true, chance: 0.16, cooldown_s: 45 },
  ],
};

const NIGHT = new Date(2026, 11, 12, 23, 0).getTime();
const NOON = new Date(2026, 11, 12, 12, 0).getTime();
const ALWAYS = () => 0;

test('健康正常且无环境输入 → idle 兜底（不再靠 health 规则绑定）', () => {
  const d = decideAction(MAP, { health: { state: 'normal' } }, {});
  assert.deepEqual(d, { action: 'idle', source: 'idle', oneShot: false, alternate: false });
});

test('observe/vet/urgent → sick（AC-04-4 状态联动，持续态）', () => {
  for (const state of ['observe', 'vet', 'urgent']) {
    const d = decideAction(MAP, { health: { state } }, {});
    assert.equal(d.action, 'sick');
    assert.equal(d.source, 'health');
    assert.equal(d.oneShot, false);
  }
});

test('健康优先级高于情绪、交互与环境动作', () => {
  const d = decideAction(MAP, {
    health: { state: 'observe' }, emotion: 'happy', gesture: 'tap', idleFor: 4000, now: NOON,
  }, {}, ALWAYS);
  assert.equal(d.action, 'sick');
});

test('情绪高于交互；一次性动作来自规则 one_shot', () => {
  const d = decideAction(MAP, { health: { state: 'normal' }, emotion: 'annoyed', gesture: 'tap' }, {});
  assert.equal(d.action, 'crouch');
  assert.equal(d.source, 'chat_emotion');
  assert.equal(d.oneShot, true);
});

test('情绪映射全表', () => {
  const expect = { happy: 'happy', relaxed: 'idle', annoyed: 'crouch', fearful: 'sad', painful: 'sick' };
  for (const [emotion, action] of Object.entries(expect)) {
    assert.equal(decideAction(MAP, { emotion }, {}).action, action);
  }
});

test('seeking_attention 与 tap 左右交替（按 source 计数）', () => {
  const counters = {};
  const first = decideAction(MAP, { gesture: 'tap' }, counters);
  assert.equal(first.action, 'idle');
  assert.equal(first.source, 'interaction');
  assert.equal(first.oneShot, false);
  const emotionCounters = {};
  assert.equal(decideAction(MAP, { emotion: 'seeking_attention' }, emotionCounters).action, 'look_left');
  assert.equal(decideAction(MAP, { emotion: 'seeking_attention' }, emotionCounters).action, 'look_left');
  emotionCounters.chat_emotion = 1;
  assert.equal(decideAction(MAP, { emotion: 'seeking_attention' }, emotionCounters).action, 'look_right');
});

test('长按 → happy 一次性', () => {
  const d = decideAction(MAP, { gesture: 'long_press' }, {});
  assert.equal(d.action, 'happy');
  assert.equal(d.oneShot, true);
});

test('无输入/无映射 → idle；未知状态不命中规则', () => {
  assert.equal(decideAction(MAP, {}, {}).action, 'idle');
  assert.equal(decideAction(null, { health: { state: 'observe' } }, {}).action, 'idle');
  assert.equal(decideAction(MAP, { health: { state: 'weird' } }, {}).action, 'idle');
});

test('health events 缺省按 none；有事件时不命中 state 规则', () => {
  assert.equal(decideAction(MAP, { health: { state: 'normal' } }, {}).action, 'idle');
  assert.equal(decideAction(MAP, { health: { state: 'normal', events: 'active' } }, {}).action, 'idle');
});

test('夜间久闲 → sleep；白天不足一小时 → 不睡', () => {
  assert.equal(decideAction(MAP, { health: { state: 'normal' }, idleFor: 901, now: NIGHT }, {}).action, 'sleep');
  assert.equal(decideAction(MAP, { health: { state: 'normal' }, idleFor: 901, now: NOON }, {}).action, 'idle');
  assert.equal(decideAction(MAP, { health: { state: 'normal' }, idleFor: 3601, now: NOON }, {}).action, 'sleep');
  assert.equal(decideAction(MAP, { health: { state: 'normal' }, idleFor: 3601, now: NOON }, {}).oneShot, false);
});

test('舔毛按概率与冷却出现，未命中回 idle', () => {
  const inputs = { health: { state: 'normal' }, idleFor: 50, ambientFor: 60, now: NOON };
  const counters = {};
  assert.equal(decideAction(MAP, inputs, counters, () => 0.5).action, 'idle');
  const groom = decideAction(MAP, inputs, counters, ALWAYS);
  assert.equal(groom.action, 'groom');
  assert.equal(groom.oneShot, true);
  // 冷却期内同一规则不会连刷。
  assert.equal(decideAction(MAP, { ...inputs, now: NOON + 10_000 }, counters, ALWAYS).action, 'idle');
  assert.equal(decideAction(MAP, { ...inputs, now: NOON + 46_000 }, counters, ALWAYS).action, 'groom');
});

test('clock 时间段支持跨零点', () => {
  assert.equal(inClockRange('22:00-07:00', NIGHT), true);
  assert.equal(inClockRange('22:00-07:00', new Date(2026, 11, 12, 6, 59).getTime()), true);
  assert.equal(inClockRange('22:00-07:00', new Date(2026, 11, 12, 7, 0).getTime()), false);
  assert.equal(inClockRange('22:00-07:00', NOON), false);
  assert.equal(inClockRange('09:00-18:00', NOON), true);
  assert.equal(inClockRange('bogus', NOON), false);
});

test('未知条件键按不命中处理', () => {
  const map = { ...MAP, rules: [{ source: 'health', condition: { mood: 'x' }, action: 'happy' }] };
  assert.equal(decideAction(map, { health: { state: 'normal' } }, {}).action, 'idle');
});

test('isActionMap 形状守卫与版本比对', () => {
  assert.equal(isActionMap(MAP), true);
  assert.equal(isActionMap({ version: 1 }), false);
  assert.equal(isActionMap(null), false);
  assert.equal(isActionMap({ ...MAP, rules: 'x' }), false);
  assert.equal(mapChanged(null, MAP), true);
  assert.equal(mapChanged(MAP, MAP), false);
  assert.equal(mapChanged(MAP, { ...MAP, version: 'am-2026-12-13' }), true);
});
