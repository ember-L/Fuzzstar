export const plans = [
  { id: 'free', label: '免费版' },
  { id: 'pro', label: '会员版' },
];

export const actions = [
  { id: 'idle', label: '待机', free: true, demo: true },
  { id: 'happy', label: '开心', free: true, demo: true },
  { id: 'crouch', label: '蹲伏', free: true, demo: true },
  { id: 'sad', label: '难过', demo: true },
  { id: 'sick', label: '不适', demo: true },
  { id: 'look_left', label: '向左看', demo: true },
  { id: 'look_right', label: '向右看', demo: true },
  { id: 'sleep', label: '睡觉' },
  { id: 'groom', label: '舔毛' },
];

export const baseActions = actions.filter(action => action.free);
export const memberActions = actions.filter(action => !action.free);
export const canSave = (plan, action) => plan === 'pro' || Boolean(action.free);
export const saveLimit = plan => actions.filter(action => canSave(plan, action)).length;
export const demoPath = action => action.demo ? `assets/rongxing/actions/${action.id}` : null;
