import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { api } from '../../core/api/api';
import { STATE_LABELS, stateTone } from './screening';
import { colors } from '../../shared/ui/theme';

interface HistoryItem { screening_id: number; state: string; redline_hit: boolean; created_at: string }
const TONE_COLORS = { ok: colors.success, watch: colors.warning, vet: colors.warning, urgent: colors.danger } as const;
const TONE_BG = { ok: colors.successBg, watch: colors.warningBg, vet: colors.warningBg, urgent: colors.dangerBg } as const;
const TONE_SYMBOL = { ok: '✓', watch: '!', vet: '!', urgent: '!' } as const;

function formatTime(iso: string) {
  const value = /Z|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`;
  return new Date(value).toLocaleString();
}

export default function ScreeningHistoryScreen() {
  const { petId } = useLocalSearchParams<{ petId: string }>();
  const router = useRouter();
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(() => {
    api.authorized<{ items: HistoryItem[] }>(`/pets/${petId}/screenings`).then(result => { setItems(result.items); setLoadFailed(false); }).catch(() => setLoadFailed(true));
  }, [petId]);
  useEffect(() => { load(); }, [load]);
  return (
    <Screen>
      <Text accessibilityRole="header" style={styles.title}>初筛历史</Text>
      {items === null ? (
        loadFailed ? (
          <Pressable accessibilityRole="button" style={styles.primary} onPress={load}><Text style={styles.primaryText}>重试</Text></Pressable>
        ) : <ActivityIndicator color={colors.accent} />
      ) : items.length === 0 ? (
        <Text style={styles.subtitle}>暂无初筛记录。</Text>
      ) : items.map(item => (
        <Pressable key={item.screening_id} accessibilityRole="button" style={styles.card}
          onPress={() => router.push(`/screening/result/${item.screening_id}`)}>
          <Text style={[styles.statePill, { color: TONE_COLORS[stateTone(item.state)], backgroundColor: TONE_BG[stateTone(item.state)] }]}>{TONE_SYMBOL[stateTone(item.state)]} {STATE_LABELS[item.state] ?? item.state}</Text>
          <Text style={styles.subtitle}>{formatTime(item.created_at)}{item.redline_hit ? ' · 命中紧急信号' : ''}</Text>
        </Pressable>
      ))}
      <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => router.back()}>
        <Text style={styles.secondaryText}>返回</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, lineHeight: 32, fontWeight: '700', color: colors.onBrand },
  subtitle: { fontSize: 14, lineHeight: 21, color: colors.secondary, marginTop: 4 },
  card: { padding: 16, borderRadius: 20, backgroundColor: colors.surface, gap: 4 },
  statePill: { fontSize: 12, lineHeight: 18, fontWeight: '600', paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', alignSelf: 'flex-start' },
  primary: { minHeight: 48, borderRadius: 24, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: colors.onBrand, fontWeight: '600', fontSize: 16, lineHeight: 24 },
  secondary: { minHeight: 48, borderRadius: 24, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.accent, fontWeight: '600', fontSize: 16, lineHeight: 24 },
});
