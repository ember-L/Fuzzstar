import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { Image, Keyboard, Platform, Pressable, StyleSheet, Text, View, type TextInputInstance } from 'react-native';
import { useCallback, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PolicyModal } from './PolicyModal';
import { Screen } from '../../shared/ui/Screen';
import { Button } from '../../shared/ui/Button';
import { Icon, type IconName } from '../../shared/ui/Icon';
import { TextField } from '../../shared/ui/TextField';
import { api } from '../../core/api/api';
import { entitlementSummary } from './account';
import { petMeta, type Pet } from '../pets/pets';
import { agreementVersions, type Consent } from './policies';
import { QUOTA_EXHAUSTED_HINT, quotaEntries, type QuotaSnapshot } from './quota';
import { ApiError } from '../../core/api/session';
import { colors, radius, spacing, typography } from '../../shared/ui/theme';

type Profile = { id: number; nickname: string };
type Entitlement = { plan: string; status: string; message: string };
const hasFloatingTabBar = Platform.OS === 'ios' && Number.parseInt(Platform.Version, 10) >= 26;

function MenuRow({ icon, title, subtitle, onPress, first }: { icon: IconName; title: string; subtitle: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.menuRow, !first && styles.menuDivider, pressed && styles.pressed]}>
      <Icon name={icon} size={22} color={colors.accent} />
      <View style={styles.menuTexts}>
        <Text style={styles.menuTitle}>{title}</Text>
        <Text style={styles.menuSubtitle}>{subtitle}</Text>
      </View>
      <Text style={styles.menuChevron}>›</Text>
    </Pressable>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const { bottom } = useSafeAreaInsets();
  // iOS 悬浮 Tab 覆盖滚动区；在原有页底留白外加上当前 Tab 的安全区。
  const contentStyle = hasFloatingTabBar ? { paddingBottom: bottom + 32 } : undefined;
  const [profile, setProfile] = useState<Profile>();
  const [consent, setConsent] = useState<Consent>();
  const [policyOpen, setPolicyOpen] = useState(false);
  const [dismissedPolicy, setDismissedPolicy] = useState<string>();
  const pendingPolicy = profile && consent && !consent.granted
    ? JSON.stringify([profile.id, consent.required.privacy, consent.required.terms]) : undefined;
  const policyVisible = focused && (policyOpen || (!!pendingPolicy && pendingPolicy !== dismissedPolicy));
  const agreement = agreementVersions(consent);
  const [pets, setPets] = useState<Pet[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [registering, setRegistering] = useState(false);
  const passwordField = useRef<TextInputInstance>(null);
  const [notice, setNotice] = useState<string | { error: string }>('');
  const noticeText = typeof notice === 'string' ? notice : notice.error;
  const [busy, setBusy] = useState(true);
  const [quota, setQuota] = useState<QuotaSnapshot>();
  const [entitlement, setEntitlement] = useState<Entitlement>();

  const resetProfile = useCallback(() => {
    setProfile(undefined); setConsent(undefined); setPets([]);
    setPolicyOpen(false); setDismissedPolicy(undefined);
    setQuota(undefined); setEntitlement(undefined);
  }, []);

  const load = useCallback(async () => {
    const me = await api.authorized<Profile>('/me');
    setProfile(me);
    const state = await api.authorized<Consent>('/consents');
    setConsent(state);
    if (!state.granted) {
      setPets([]); setQuota(undefined); setEntitlement(undefined);
      return;
    }
    setPets(await api.authorized<Pet[]>('/pets'));
    setQuota(await api.authorized<QuotaSnapshot>('/quota'));
    setEntitlement(await api.authorized<Entitlement>('/me/entitlement'));
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    void load().catch(error => {
      if (!active) return;
      if (error instanceof ApiError && error.status === 401) resetProfile();
      else setNotice(error instanceof Error ? error.message : '暂时无法加载账号');
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [load, resetProfile]));

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setNotice('');
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (profile && error instanceof ApiError && error.status === 401) resetProfile();
      if (error instanceof ApiError && (error.code === 'CONSENT_REQUIRED' || error.code === 'CONSENT_VERSION_CHANGED')) {
        setConsent(undefined); setPets([]);
        if (error.code === 'CONSENT_VERSION_CHANGED') {
          setConsent(await api.authorized<Consent>('/consents').catch(() => undefined));
        }
      }
      setNotice({ error: error instanceof Error ? error.message : '暂时无法完成操作' });
    } finally {
      setBusy(false);
    }
  }

  const missingCredentials = !email.trim() || !password;
  const submitCredentials = () => {
    if (busy || missingCredentials) return;
    Keyboard.dismiss();
    void run(async () => {
      if (registering) {
        const result = await api.sendVerification('/auth/register', email.trim(), password);
        setRegistering(false);
        setNotice(result.message);
        setPassword('');
      } else {
        await api.login(email.trim(), password);
        setPassword('');
        await load();
      }
    });
  };

  const json = (method: string, body: object): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const agreeToPolicies = () => {
    if (!agreement || busy) return;
    setPolicyOpen(true);
    void run(async () => {
      const state = await api.authorized<Consent>('/consents', json('POST', agreement));
      setConsent(state);
      setPolicyOpen(false);
      await load();
      setNotice('已确认隐私政策与服务协议');
    });
  };
  const viewPolicies = () => {
    Keyboard.dismiss();
    setPolicyOpen(true);
  };
  const openPet = (pet?: Pet) => router.push(pet ? `/pet/${pet.id}` : '/pet/new');

  return (
    <Screen contentStyle={[contentStyle, !profile && styles.authContent]} adjustForKeyboard={!profile}>
      {!profile ? (
        <>
          <View style={styles.authHeader}>
            <Image source={require('../../../assets/figma/logo.png')} style={styles.authLogo} accessible={false} />
            <Text style={styles.authBrand}>绒星 · 星光护绒</Text>
            <Text accessibilityRole="header" style={styles.authTitle}>{registering ? '创建绒星账号' : '登录绒星'}</Text>
            <Text style={styles.authSubtitle}>{registering ? '验证邮箱后，就可以登录。' : '照顾猫咪的点滴，都在这里。'}</Text>
          </View>
          <View style={styles.authCard}>
            <View style={styles.authField}>
              <Text style={styles.authLabel}>邮箱</Text>
              <TextField accessibilityLabel="邮箱" placeholder="请输入邮箱地址" autoCapitalize="none" autoCorrect={false}
                autoComplete="email" keyboardType="email-address" returnKeyType="next" submitBehavior="submit"
                onSubmitEditing={() => passwordField.current?.focus()} value={email} onChangeText={setEmail} editable={!busy} style={styles.authInput} />
            </View>
            <View style={styles.authField}>
              <Text style={styles.authLabel}>密码</Text>
              <TextField ref={passwordField} accessibilityLabel="密码" placeholder="请输入密码" secureTextEntry autoCapitalize="none"
                autoComplete={registering ? 'new-password' : 'current-password'} returnKeyType="go" onSubmitEditing={submitCredentials}
                value={password} onChangeText={setPassword} editable={!busy} style={styles.authInput} />
              {registering ? <Text style={styles.bodyText}>至少 8 位，同时包含字母和数字。</Text> : null}
            </View>
            {noticeText ? <Text accessibilityLiveRegion="polite" style={[styles.notice, typeof notice !== 'string' && styles.authError]}>{noticeText}</Text> : null}
            <Button title={registering ? '注册并发送验证邮件' : '登录'} busy={busy} disabled={missingCredentials}
              onPress={submitCredentials} style={styles.authSubmit} />
            {busy ? <Text accessibilityLiveRegion="polite" style={styles.busyText}>处理中…</Text> : null}
          </View>
          <View style={styles.authActions}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => {
              setRegistering(!registering); setPassword(''); setNotice('');
            }} style={({ pressed }) => [styles.authAction, pressed && styles.pressed]}>
              <Text style={styles.authActionText}>{registering ? '已有账号？返回登录' : '创建账号'}</Text>
            </Pressable>
            {!registering ? (
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => {
                if (missingCredentials) { setNotice('填写邮箱和密码后，即可补发验证邮件。'); return; }
                Keyboard.dismiss();
                void run(async () => setNotice((await api.sendVerification('/auth/resend-verification', email.trim(), password)).message));
              }} style={({ pressed }) => [styles.authAction, pressed && styles.pressed]}>
                <Text style={styles.authActionText}>补发验证邮件</Text>
              </Pressable>
            ) : null}
            <Button title="查看隐私政策与服务协议" variant="secondary" onPress={viewPolicies} />
          </View>
        </>
      ) : (
        <>
          <Text accessibilityRole="header" style={styles.pageTitle}>我的</Text>
          {noticeText ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{noticeText}</Text> : null}
          {busy ? <Text accessibilityLiveRegion="polite" style={styles.busyText}>处理中…</Text> : null}
          {/* 用户信息卡 */}
          <View style={styles.userCard}>
            <View style={styles.userAvatar}><Icon name="user" size={20} color={colors.accent} /></View>
            <View style={styles.userTexts}>
              <Text style={styles.userName}>{profile.nickname}</Text>
              <Text style={styles.userNote}>邮箱账号 · 已登录</Text>
            </View>
          </View>

          {!consent ? <Button title="重新加载账号资料" variant="secondary" busy={busy} onPress={() => void run(load)} /> : null}

          {consent && !consent.granted ? (
            <View style={styles.formCard}>
              <Text style={styles.formTitle}>隐私与服务协议</Text>
              <Text style={styles.bodyText}>请阅读并同意两份文件后再使用猫咪档案等功能，不同意可退出登录。</Text>
              <Button title={agreement ? '阅读并确认隐私政策与服务协议' : '查看隐私政策与服务协议'}
                variant={agreement ? 'primary' : 'secondary'} onPress={viewPolicies} />
            </View>
          ) : null}

          {consent?.granted ? <Button title="打开动作工作台" variant="secondary" onPress={() => router.push('/studio')} /> : null}

          {consent?.granted ? (
            <>
              {/* 我的猫咪 */}
              <Text style={styles.groupLabel}>我的猫咪</Text>
              <View style={styles.listCard}>
                {pets.map((pet, index) => (
                  <Pressable key={pet.id} accessibilityRole="button" onPress={() => openPet(pet)}
                    style={({ pressed }) => [styles.petRow, index > 0 && styles.menuDivider, pressed && styles.pressed]}>
                    <Image source={require('../../../assets/figma/cat-avatar.png')} style={styles.petAvatar} />
                    <View style={styles.menuTexts}>
                      <Text style={styles.menuTitle}>{pet.name}</Text>
                      <Text style={styles.menuSubtitle}>{petMeta(pet)}</Text>
                    </View>
                    {index === 0 ? <Text style={styles.defaultTag}>默认</Text> : null}
                    <Text style={styles.menuChevron}>›</Text>
                  </Pressable>
                ))}
                {!pets.length ? <Text style={styles.emptyNote}>还没有猫咪档案，添加你的第一只猫咪吧。</Text> : null}
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: pets.length >= 5 || busy }}
                  onPress={() => { if (pets.length >= 5) { setNotice('最多创建 5 只猫咪。'); return; } router.push('/pet/new'); }}
                  style={({ pressed }) => [styles.petRow, pets.length > 0 && styles.menuDivider, pressed && styles.pressed, (pets.length >= 5 || busy) && styles.dim]}>
                  <Text style={styles.addPlus}>＋</Text>
                  <View style={styles.menuTexts}><Text style={styles.addLabel}>添加猫咪档案</Text></View>
                  <Text style={styles.menuChevron}>›</Text>
                </Pressable>
              </View>

              {/* 健康与档案 */}
              <Text style={styles.groupLabel}>健康与档案</Text>
              <View style={styles.listCard}>
                <MenuRow first icon="file" title="猫咪档案管理" subtitle="名字、品种、生日、绝育状态"
                  onPress={() => openPet(pets[0])} />
                <MenuRow icon="clock" title="健康记录历史" subtitle="初筛、饮食、体重按时间查看"
                  onPress={() => { if (pets[0]) router.push(`/timeline/${pets[0].id}`); else setNotice('先创建猫咪档案，再查看健康记录。'); }} />
                <MenuRow icon="bell" title="提醒设置" subtitle="喂养时段与初筛复查提醒"
                  onPress={() => { if (pets[0]) router.push(`/reminders/${pets[0].id}`); else setNotice('先创建猫咪档案，再设置提醒。'); }} />
              </View>

              {/* 账号与数据 */}
              <Text style={styles.groupLabel}>账号与数据</Text>
              <View style={styles.listCard}>
                <MenuRow first icon="shield" title="隐私与数据" subtitle="授权管理、数据删除、账号注销" onPress={() => router.push('/privacy')} />
                <MenuRow icon="file" title="隐私政策与服务协议" subtitle="查看 App 内置协议正文" onPress={viewPolicies} />
                <MenuRow icon="settings" title="帮助与反馈" subtitle="常见问题、联系支持" onPress={() => router.push('/help')} />
              </View>

              {/* 今日配额与权益（功能卡，画板未含） */}
              <View style={styles.formCard}>
                <Text style={styles.formTitle}>今日用量</Text>
                {quotaEntries(quota).map(entry => (
                  <Text key={entry.metric} style={styles.quotaText}>{entry.label}：{entry.used}/{entry.limit}{entry.exhausted ? ' · ' + QUOTA_EXHAUSTED_HINT : ''}</Text>
                ))}
                {!quota ? <Text style={styles.bodyText}>用量加载中…</Text> : null}
                <Text style={styles.formTitle}>会员权益</Text>
                <Text style={styles.quotaText}>{entitlementSummary(entitlement)}</Text>
                <Text style={styles.bodyText}>测试期不提供付费功能，所有权益免费开放。</Text>
              </View>
            </>
          ) : null}

          <Button title="在此设备退出登录" variant="secondary" busy={busy} onPress={() => void run(async () => {
            await api.clear();
            resetProfile();
          })} />
        </>
      )}
      {policyVisible ? <PolicyModal
        pending={!!pendingPolicy}
        busy={busy}
        error={profile && !consent?.granted && typeof notice !== 'string' ? notice.error : undefined}
        onClose={() => { if (pendingPolicy) setDismissedPolicy(pendingPolicy); setPolicyOpen(false); }}
        onAgree={agreement ? agreeToPolicies : undefined}
      /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  authContent: { paddingTop: spacing.s6 },
  authHeader: { alignItems: 'center', gap: spacing.s2, paddingBottom: spacing.s2 },
  authLogo: { width: 72, height: 72, marginBottom: spacing.s1 },
  authBrand: { ...typography.label, color: colors.accent },
  authTitle: { ...typography.pageTitle, color: colors.onBrand, textAlign: 'center' },
  authSubtitle: { ...typography.caption, color: colors.secondary, textAlign: 'center' },
  authCard: { padding: spacing.s5, gap: spacing.s4, backgroundColor: colors.surfaceRaised, borderRadius: radius.lg },
  authField: { gap: spacing.s2 },
  authLabel: { ...typography.label, color: colors.text },
  authInput: { borderRadius: 16, backgroundColor: colors.background, paddingHorizontal: spacing.s5 },
  authSubmit: { height: 'auto', minHeight: 48, paddingVertical: spacing.s2 },
  authActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: spacing.s3 },
  authAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.s2 },
  authActionText: { ...typography.caption, fontWeight: '600', color: colors.accent },
  pageTitle: { ...typography.pageTitle, color: colors.text },
  notice: { color: colors.text, backgroundColor: colors.brandSoft, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 21 },
  authError: { color: colors.danger, backgroundColor: colors.dangerBg },
  busyText: { fontSize: 12, color: colors.secondary },
  bodyText: { fontSize: 14, lineHeight: 21, color: colors.secondary },
  pressed: { opacity: 0.85 },
  dim: { opacity: 0.6 },
  userCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.surfaceRaised, borderRadius: 16, padding: 14, minHeight: 67 },
  userAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  userTexts: { flex: 1, gap: 2 },
  userName: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: colors.text },
  userNote: { fontSize: 11, color: colors.secondary },
  groupLabel: { fontSize: 12, fontWeight: '500', color: colors.secondary, marginTop: 8 },
  listCard: { backgroundColor: colors.surfaceRaised, borderRadius: 16, paddingHorizontal: 14 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 44 },
  menuDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  menuTexts: { flex: 1, gap: 2 },
  menuTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  menuSubtitle: { fontSize: 12, lineHeight: 18, color: colors.secondary },
  menuChevron: { fontSize: 25, lineHeight: 34, color: colors.chevron },
  petRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 44 },
  petAvatar: { width: 42, height: 42, borderRadius: 21 },
  defaultTag: { fontSize: 11, fontWeight: '500', color: colors.accent },
  addPlus: { fontSize: 24, lineHeight: 32, color: colors.accent, width: 42, textAlign: 'center' },
  addLabel: { fontSize: 14, fontWeight: '500', color: colors.text },
  emptyNote: { fontSize: 12, color: colors.secondary, paddingVertical: 12 },
  formCard: { padding: 16, borderRadius: 20, backgroundColor: colors.surfaceRaised, gap: 12 },
  formTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  quotaText: { fontSize: 14, lineHeight: 21, color: colors.text },
});
