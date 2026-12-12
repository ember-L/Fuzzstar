import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { Button } from '../../shared/ui/Button';
import { PageHeader } from '../../shared/ui/PageHeader';
import { api } from '../../core/api/api';
import { DELETION_CONFIRM_LABEL, DELETION_NOTICE, TRAINING_NOTICE, trainingConsentBody } from './account';
import { getPermissionState, requestPermission, type PermissionState } from '../reminders/notifications';
import { type Consent } from './policies';
import { ApiError } from '../../core/api/session';
import { colors } from '../../shared/ui/theme';

export default function PrivacyScreen() {
  const router = useRouter();
  const [consent, setConsent] = useState<Consent>();
  const [notifyState, setNotifyState] = useState<PermissionState>('undetermined');
  const [trainingAsk, setTrainingAsk] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | { error: string }>('');
  const noticeText = typeof notice === 'string' ? notice : notice.error;

  const load = useCallback(() => api.authorized<Consent>('/consents').then(value => { setConsent(value); }), []);
  useEffect(() => {
    let active = true;
    load().catch(e => { if (active) setNotice({ error: e instanceof Error ? e.message : '暂时无法加载授权状态' }); });
    getPermissionState().then(v => { if (active) setNotifyState(v); }).catch(() => {});
    return () => { active = false; };
  }, [load]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setNotice(''); setBusy(true);
    try { await action(); }
    catch (e) { setNotice({ error: e instanceof ApiError || e instanceof Error ? e.message : '暂时无法完成操作' }); }
    finally { setBusy(false); }
  }
  const json = (method: string, body: object): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  if (deleted) {
    return (
      <Screen>
        <PageHeader title="隐私与数据" />
        <View style={styles.card}>
          <Text style={styles.cardTitle}>注销申请已提交</Text>
          <Text style={styles.body}>账号已冻结，满 15 天后由清理任务处理主服务数据。</Text>
          <Button title="返回登录" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <PageHeader title="隐私与数据" />
      {noticeText ? <Text accessibilityLiveRegion="polite" style={[styles.notice, typeof notice !== 'string' && styles.noticeError]}>{noticeText}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>通知权限</Text>
        <Text style={styles.body}>{notifyState === 'granted'
          ? '已开启：observe 初筛 24 小时后会收到复查提醒。'
          : '未开启：复查提醒将以应用内横幅呈现，不影响任何功能。'}</Text>
        {notifyState !== 'granted' ? (
          <Button title="重新授权通知" variant="secondary" busy={busy} onPress={() => void run(async () => { setNotifyState(await requestPermission()); })} />
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>训练数据授权</Text>
        {consent?.training_granted ? (
          <>
            <Text style={styles.body}>已允许将匿名使用数据用于模型训练。</Text>
            <Button title="撤销训练授权" variant="secondary" busy={busy} onPress={() => void run(async () => {
              await api.authorized('/consents/training', json('POST', trainingConsentBody(false)));
              await load();
            })} />
          </>
        ) : trainingAsk ? (
          <>
            <Text style={styles.body}>{TRAINING_NOTICE}</Text>
            <Button title="确认授权" busy={busy} onPress={() => void run(async () => {
              await api.authorized('/consents/training', json('POST', trainingConsentBody(true)));
              setTrainingAsk(false); await load();
            })} />
            <Button title="不允许" variant="secondary" busy={busy} onPress={() => void run(async () => {
              await api.authorized('/consents/training', json('POST', trainingConsentBody(false)));
              setTrainingAsk(false); await load();
            })} />
          </>
        ) : (
          <>
            <Text style={styles.body}>默认不允许。授权与否都不影响任何功能。</Text>
            <Button title="设置训练授权" variant="secondary" busy={busy} onPress={() => setTrainingAsk(true)} />
          </>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>注销账号</Text>
        {deleting ? (
          <>
            <Text style={styles.body}>{DELETION_NOTICE}</Text>
            <Button title={DELETION_CONFIRM_LABEL} busy={busy} onPress={() => void run(async () => {
              await api.authorized('/me', { method: 'DELETE' });
              await api.clear();
              setDeleted(true);
            })} />
            <Button title="取消注销" variant="secondary" disabled={busy} onPress={() => setDeleting(false)} />
          </>
        ) : (
          <Button title="申请注销账号" variant="secondary" busy={busy} onPress={() => setDeleting(true)} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { color: colors.text, backgroundColor: colors.brandSoft, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 21 },
  noticeError: { color: colors.danger, backgroundColor: colors.dangerBg },
  card: { padding: 16, borderRadius: 20, backgroundColor: colors.surfaceRaised, gap: 12 },
  cardTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  body: { fontSize: 14, lineHeight: 21, color: colors.secondary },
});
