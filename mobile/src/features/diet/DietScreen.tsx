import { Link, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { api } from '../../core/api/api';
import { BACKDATE_OPTIONS, FOOD_LABELS, fedAtFor, localDate, parseAmount, shiftDay, tzOffsetMinutes, type DietRecord } from './diet';
import { getOfflineStore } from '../../core/offline/offline-store';
import { offlineSync } from '../../core/offline/offline-sync';
import { classifyFailure, dietQueueItem, generateKey, parseDietBody, type QueueItem } from '../../core/offline/retry-queue';
import { ApiError } from '../../core/api/session';
import { formatClock } from '../health/timeline';
import { colors } from '../../shared/ui/theme';

interface DailyView { date: string; items: DietRecord[]; total_g: number; total_kcal: number; count: number }

const FOOD_TYPES = ['dry', 'wet', 'snack', 'other'] as const;

function dayLabel(day: string): string {
  const today = localDate();
  if (day === today) return '今天';
  if (day === shiftDay(today, -1)) return '昨天';
  const [, month, date] = day.split('-');
  return `${Number(month)}月${Number(date)}日`;
}

function recordDay(fedAt: string): string {
  const value = /Z|[+-]\d{2}:\d{2}$/.test(fedAt) ? fedAt : `${fedAt}Z`;
  return localDate(new Date(value));
}

export default function DietScreen() {
  const { petId, date } = useLocalSearchParams<{ petId: string; date?: string }>();
  const [day, setDay] = useState(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : localDate());
  const [daily, setDaily] = useState<DailyView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [foodType, setFoodType] = useState<string>('dry');
  const [amountText, setAmountText] = useState('');
  const [hours, setHours] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState<QueueItem[]>([]);

  const load = useCallback((target: string) => {
    api.authorized<DailyView>(`/pets/${petId}/diet?date=${target}&tz_offset_minutes=${tzOffsetMinutes()}`)
      .then(data => { setDaily(data); setLoadFailed(false); })
      .catch(() => setLoadFailed(true));
  }, [petId]);
  useEffect(() => { load(day); }, [day, load]);

  // 浅离线（F07-5）：待同步队列本地可见；补发成功/被拒时刷新当日明细。
  const loadPending = useCallback(() => {
    getOfflineStore().then(store => store.queue.list())
      .then(items => setPending(items.filter(item => item.kind === 'diet' && item.petId === Number(petId))))
      .catch(() => {});
  }, [petId]);
  useEffect(() => { loadPending(); }, [loadPending]);
  useEffect(() => {
    const unsubscribe = offlineSync.subscribe(result => {
      if (result.synced > 0) { load(day); setInfo(null); }
      const rejected = result.dropped.filter(d => d.item.kind === 'diet' && d.item.petId === Number(petId));
      if (rejected.length > 0) setMessage(`一条待同步记录被拒绝：${rejected[0].error}`);
      loadPending();
    });
    void offlineSync.drainNow();
    return unsubscribe;
  }, [day, load, loadPending, petId]);

  // 快录三步：进入页面 → 输入克数 → 点「记一笔」（类型默认干粮、时间默认现在）。
  const submit = async () => {
    const parsed = parseAmount(amountText);
    if (!parsed.ok) { setMessage(parsed.message); return; }
    const body: Record<string, unknown> = { food_type: foodType, amount_g: parsed.value };
    if (hours > 0) body.fed_at = fedAtFor(hours);
    if (note.trim()) body.note = note.trim();
    const key = generateKey();
    setBusy(true); setMessage(null); setInfo(null);
    try {
      const record = await api.authorized<DietRecord>(`/pets/${petId}/diet`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(body),
      });
      setAmountText(''); setNote(''); setHours(0);
      const target = recordDay(record.fed_at);
      if (target !== day) setDay(target); else load(day);
    } catch (error) {
      if (classifyFailure(error) === 'retry') {
        // 断网/服务暂不可用：入持久队列，联网后带同一幂等键自动补发，不产生重复记录。
        try {
          const store = await getOfflineStore();
          await store.queue.insert(dietQueueItem(Number(petId), body, key, Date.now()));
          setAmountText(''); setNote(''); setHours(0);
          setInfo('已保存，待同步；联网后自动补发。');
          loadPending();
        } catch {
          setMessage('离线保存失败，请稍后重试');
        }
      } else {
        setMessage(error instanceof ApiError ? error.message : '记录失败，请稍后重试');
      }
    } finally { setBusy(false); }
  };

  const remove = async (id: number) => {
    setBusy(true); setMessage(null);
    try {
      await api.authorized(`/pets/${petId}/diet/${id}`, { method: 'DELETE' });
      load(day);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : '删除失败，请稍后重试');
    } finally { setBusy(false); }
  };

  const atToday = day >= localDate();
  const pendingForDay = pending.filter(item => recordDay(parseDietBody(item).fed_at) === day);
  return (
    <Screen>
      <Text accessibilityRole="header" style={styles.title}>饮食记录</Text>
      <View style={styles.dayNav}>
        <Pressable accessibilityRole="button" accessibilityLabel="前一天" style={styles.dayButton} onPress={() => setDay(shiftDay(day, -1))}>
          <Text style={styles.dayButtonText}>‹ 前一天</Text>
        </Pressable>
        <Text style={styles.dayLabel}>{dayLabel(day)} · {day}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="后一天" accessibilityState={{ disabled: atToday }}
          style={[styles.dayButton, atToday && styles.disabled]} onPress={() => { if (!atToday) setDay(shiftDay(day, 1)); }}>
          <Text style={styles.dayButtonText}>后一天 ›</Text>
        </Pressable>
      </View>
      {daily === null ? (
        loadFailed ? (
          <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => load(day)}><Text style={styles.secondaryText}>重试</Text></Pressable>
        ) : <ActivityIndicator color={colors.accent} />
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>当日合计</Text>
          <Text style={styles.total}>{daily.total_g}g · {daily.total_kcal} kcal · {daily.count} 笔</Text>
          <Text style={styles.subtitle}>热量仅按干粮/湿粮标准密度估算，零食与其他不计入。</Text>
          {daily.items.length === 0 ? <Text style={styles.subtitle}>这一天还没有饮食记录。</Text> : daily.items.map(item => (
            <View key={item.id} style={styles.record}>
              <View style={styles.recordText}>
                <Text style={styles.recordTitle}>{FOOD_LABELS[item.food_type] ?? item.food_type} {item.amount_g}g{item.kcal_est !== null ? ` · ${item.kcal_est} kcal` : ''}</Text>
                <Text style={styles.subtitle}>{formatClock(item.fed_at)}{item.food_name ? ` · ${item.food_name}` : ''}{item.note ? ` · ${item.note}` : ''}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`删除 ${FOOD_LABELS[item.food_type] ?? item.food_type} ${item.amount_g}克记录`}
                style={styles.delete} onPress={() => remove(item.id)} disabled={busy}>
                <Text style={styles.deleteText}>删除</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>快速记一笔</Text>
        <View style={styles.chips}>
          {FOOD_TYPES.map(type => (
            <Pressable key={type} accessibilityRole="button" accessibilityState={{ selected: foodType === type }}
              style={[styles.chip, foodType === type && styles.activeChip]} onPress={() => setFoodType(type)}>
              <Text style={styles.chipText}>{FOOD_LABELS[type]}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput style={styles.input} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad"
          placeholder="克数，如 50" placeholderTextColor={colors.secondary} accessibilityLabel="喂食克数" maxLength={7} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {BACKDATE_OPTIONS.map(option => (
            <Pressable key={option.hours} accessibilityRole="button" accessibilityState={{ selected: hours === option.hours }}
              style={[styles.chip, hours === option.hours && styles.activeChip]} onPress={() => setHours(option.hours)}>
              <Text style={styles.chipText}>{option.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="备注（可选，如 换了新粮）"
          placeholderTextColor={colors.secondary} accessibilityLabel="备注" maxLength={255} />
        <Pressable accessibilityRole="button" style={[styles.primary, busy && styles.disabled]} onPress={submit} disabled={busy}>
          <Text style={styles.primaryText}>{busy ? '记录中…' : '记一笔'}</Text>
        </Pressable>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        {info ? <Text accessibilityLiveRegion="polite" style={styles.info}>{info}</Text> : null}
      </View>
      {pendingForDay.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>待同步</Text>
          {pendingForDay.map(item => {
            const parsed = parseDietBody(item);
            return (
              <View key={item.id} style={styles.record}>
                <View style={styles.recordText}>
                  <Text style={styles.recordTitle}>{FOOD_LABELS[parsed.food_type] ?? '其他'} {parsed.amount_g}g · 待同步</Text>
                  <Text style={styles.subtitle}>{formatClock(parsed.fed_at)}{parsed.note ? ` · ${parsed.note}` : ''}</Text>
                </View>
              </View>
            );
          })}
          <Text style={styles.subtitle}>联网后自动补发，不会产生重复记录。</Text>
        </View>
      ) : null}
      <Link href={`/feeding/${petId}`} style={styles.link}>查看喂养参考（RER/DER）</Link>
      <Link href={`/reminders/${petId}`} style={styles.link}>喂养提醒</Link>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, lineHeight: 32, fontWeight: '700', color: colors.onBrand },
  subtitle: { fontSize: 12, lineHeight: 18, color: colors.secondary, marginTop: 2 },
  dayNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  dayButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.surface },
  dayButtonText: { fontSize: 14, lineHeight: 21, fontWeight: '600', color: colors.text },
  dayLabel: { fontSize: 14, lineHeight: 21, fontWeight: '700', color: colors.text },
  disabled: { opacity: 0.45 },
  card: { padding: 16, borderRadius: 20, backgroundColor: colors.surface, gap: 8 },
  cardTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  total: { fontSize: 20, lineHeight: 28, fontWeight: '700', color: colors.text },
  record: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  recordText: { flex: 1 },
  recordTitle: { fontSize: 14, lineHeight: 21, fontWeight: '600', color: colors.text },
  delete: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
  deleteText: { fontSize: 14, lineHeight: 21, color: colors.accent, textDecorationLine: 'underline' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  activeChip: { backgroundColor: colors.soft, borderColor: colors.brand },
  chipText: { fontSize: 14, lineHeight: 21, fontWeight: '600', color: colors.text },
  input: { minHeight: 56, borderRadius: 16, backgroundColor: colors.background, paddingHorizontal: 20, fontSize: 16, lineHeight: 24, color: colors.text },
  primary: { minHeight: 48, borderRadius: 24, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  secondary: { minHeight: 48, borderRadius: 24, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: colors.onBrand, fontWeight: '600', fontSize: 16, lineHeight: 24 },
  secondaryText: { color: colors.accent, fontWeight: '600', fontSize: 16, lineHeight: 24 },
  message: { fontSize: 14, lineHeight: 21, color: colors.warning },
  info: { fontSize: 14, lineHeight: 21, color: colors.success },
  link: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 12, backgroundColor: colors.soft, color: colors.text, fontSize: 14, lineHeight: 21, fontWeight: '600', overflow: 'hidden' },
});
