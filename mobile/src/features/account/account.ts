export const DELETION_NOTICE = '注销后账号将被冻结、无法登录。满 15 天后，清理任务会物理清除主服务的账号资料、业务记录及纳入清理的云端媒体，完成后无法恢复。动作工作台生成文件和已导出的副本不随账号注销清理。';
export const DELETION_CONFIRM_LABEL = '我已了解，确认注销';
export const TRAINING_NOTICE = '是否允许绒星将你的匿名使用数据用于模型训练？默认不允许；拒绝不影响任何功能，你可以随时更改。';

export function trainingConsentBody(granted: boolean): { granted: boolean } {
  return { granted };
}

export function entitlementSummary(entitlement: { plan?: string; message?: string } | null | undefined): string {
  const plan = entitlement?.plan === 'pro' ? '专业版' : '免费版';
  return plan + ' · ' + (entitlement?.message || '测试期免费');
}
