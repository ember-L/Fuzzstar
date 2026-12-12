// 动作映射引擎（FRD 附录 C / F04-4）。映射由 GET /config/action-map 版本化下发，
// 本模块只按服务端规则匹配，不内置规则副本：改映射不改代码。纯函数，便于测试。
//
// 条件类型：state/events/emotion/gesture 为等值匹配（值可为数组）；
// idle_for_s/since_ambient_s 为「达到阈值」；clock 为本地时间段（支持跨零点）。
// 未知条件按不命中处理：旧客户端遇到新规则不会误触发。

export interface ActionMapRule {
  source: string;
  condition: Record<string, string | string[] | number>;
  action: string | string[];
  note?: string;
  one_shot?: boolean;
  chance?: number;
  cooldown_s?: number;
}

export interface ActionMap {
  version: string;
  actions: string[];
  priority: string[];
  rules: ActionMapRule[];
}

export interface TriggerInputs {
  health?: { state: string; events?: string } | null;
  emotion?: string | null;
  gesture?: string | null;
  /** 自上次交互/情绪触发起算的空闲秒数。 */
  idleFor?: number;
  /** 自进入待机起算的秒数；一次性动作结束会重置。 */
  ambientFor?: number;
  /** 本地时间毫秒时间戳，用于 clock 条件与 chance 冷却。 */
  now?: number;
}

export interface ActionDecision {
  action: string;
  source: string;
  oneShot: boolean;
  alternate: boolean;
}

const IDLE: ActionDecision = { action: 'idle', source: 'idle', oneShot: false, alternate: false };

const NUMERIC_KEYS = new Set(['idle_for_s', 'since_ambient_s']);
const KNOWN_KEYS = new Set(['state', 'events', 'emotion', 'gesture', 'clock', ...NUMERIC_KEYS]);

export function isActionMap(value: unknown): value is ActionMap {
  if (!value || typeof value !== 'object') return false;
  const map = value as Record<string, unknown>;
  return typeof map.version === 'string' && map.version.length > 0
    && Array.isArray(map.actions) && map.actions.every(a => typeof a === 'string')
    && Array.isArray(map.priority) && map.priority.every(p => typeof p === 'string')
    && Array.isArray(map.rules);
}

export function mapChanged(cached: ActionMap | null, fetched: ActionMap): boolean {
  return !cached || cached.version !== fetched.version;
}

function clockMinutes(now: number): number {
  const date = new Date(now);
  return date.getHours() * 60 + date.getMinutes();
}

function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** "22:00-07:00" 支持跨零点；格式非法视为不命中。 */
export function inClockRange(range: string, now: number): boolean {
  const [start, end] = range.split('-');
  const from = parseClock(start ?? '');
  const to = parseClock(end ?? '');
  if (from === null || to === null) return false;
  const at = clockMinutes(now);
  return from <= to ? at >= from && at < to : at >= from || at < to;
}

function inputsFor(source: string, inputs: TriggerInputs, now: number): Record<string, string | number> | null {
  if (source === 'health') {
    if (!inputs.health) return null;
    return { state: inputs.health.state, events: inputs.health.events ?? 'none' };
  }
  if (source === 'chat_emotion') return inputs.emotion ? { emotion: inputs.emotion } : null;
  if (source === 'interaction') return inputs.gesture ? { gesture: inputs.gesture } : null;
  if (source === 'ambient') {
    if (inputs.idleFor === undefined && inputs.ambientFor === undefined) return null;
    return {
      idle_for_s: inputs.idleFor ?? 0,
      since_ambient_s: inputs.ambientFor ?? 0,
      clock: now,
    };
  }
  return null;
}

function matches(rule: ActionMapRule, values: Record<string, string | number>, now: number): boolean {
  for (const [key, expected] of Object.entries(rule.condition)) {
    if (!KNOWN_KEYS.has(key)) return false;
    if (key === 'clock') {
      if (typeof expected !== 'string' || !inClockRange(expected, now)) return false;
      continue;
    }
    if (NUMERIC_KEYS.has(key)) {
      if (typeof expected !== 'number') return false;
      const actual = values[key];
      if (typeof actual !== 'number' || actual < expected) return false;
      continue;
    }
    const actual = values[key];
    if (actual === undefined) return false;
    if (Array.isArray(expected)) {
      if (!expected.includes(String(actual))) return false;
    } else if (String(expected) !== String(actual)) {
      return false;
    }
  }
  return true;
}

// 按 priority 顺序取第一条命中规则；数组动作按 counters[source] 交替。
// one_shot 由规则显式下发（缺省沿用旧启发式：health 持续、其余一次性）。
// 映射到 idle 的规则视为「回归待机」，不参与优先级覆盖（附录 C：待机是最低优先级基线）。
export function decideAction(
  map: ActionMap | null,
  inputs: TriggerInputs,
  counters: Record<string, number>,
  random: () => number = Math.random,
): ActionDecision {
  if (!map) return IDLE;
  const now = inputs.now ?? Date.now();
  let standby: ActionDecision | null = null;
  for (const source of map.priority) {
    if (source === 'idle') continue;
    const values = inputsFor(source, inputs, now);
    if (!values) continue;
    for (const rule of map.rules) {
      if (rule.source !== source || !matches(rule, values, now)) continue;
      if (rule.chance !== undefined) {
        const key = `cooldown:${rule.source}:${rule.action.toString()}`;
        const wait = (rule.cooldown_s ?? 0) * 1000;
        if (now - (counters[key] ?? -Infinity) < wait) continue;
        if (random() >= rule.chance) continue;
        counters[key] = now;
      }
      if (Array.isArray(rule.action)) {
        if (rule.action.length === 0) continue;
        const index = (counters[source] ?? 0) % rule.action.length;
        return { action: rule.action[index], source, oneShot: rule.one_shot ?? true, alternate: true };
      }
      if (rule.action === 'idle') {
        if (!standby) standby = { action: 'idle', source, oneShot: false, alternate: false };
        continue;
      }
      return { action: rule.action, source, oneShot: rule.one_shot ?? source !== 'health', alternate: false };
    }
  }
  return standby ?? IDLE;
}
