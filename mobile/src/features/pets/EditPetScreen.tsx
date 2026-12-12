import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { PetForm } from './PetForm';
import { Button } from '../../shared/ui/Button';
import { PageHeader } from '../../shared/ui/PageHeader';
import { api } from '../../core/api/api';
import { cancelPetFeeding, cancelPetRechecks } from '../reminders/notifications';
import { type Pet } from './pets';
import { colors } from '../../shared/ui/theme';

export default function EditPetScreen() {
  const { petId } = useLocalSearchParams<{ petId: string }>();
  const router = useRouter();
  const [pet, setPet] = useState<Pet>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.authorized<Pet>(`/pets/${petId}`)
      .then(value => { if (active) setPet(value); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : '暂时无法加载档案'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [petId]);

  const confirmRemove = async () => {
    if (removeBusy) return;
    setRemoveBusy(true); setError('');
    try {
      await api.authorized(`/pets/${petId}`, { method: 'DELETE' });
      // 档案删除（F02-3）：同步取消该猫全部复查与喂养提醒，避免幽灵通知。
      await cancelPetRechecks(Number(petId)).catch(() => {});
      await cancelPetFeeding(Number(petId)).catch(() => {});
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : '暂时无法移除，请稍后重试');
      setRemoveBusy(false);
    }
  };

  return (
    <Screen adjustForKeyboard>
      <PageHeader title={pet ? `编辑 · ${pet.name}` : '编辑猫咪档案'} />
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      {pet ? <PetForm initial={pet} onSaved={() => router.back()} onCancel={() => router.back()} />
        : loading ? <Text style={styles.loading}>档案加载中…</Text> : null}
      {pet ? (
        <View style={styles.removeCard}>
          <Text style={styles.removeTitle}>移除档案</Text>
          <Text style={styles.removeNote}>确定移除 {pet.name} 的档案？移除后档案不再显示，并取消该猫的复查与喂养提醒。</Text>
          {removing ? (
            <>
              <Button title="确认移除" variant="secondary" busy={removeBusy} onPress={() => void confirmRemove()} />
              <Button title="取消移除" variant="secondary" disabled={removeBusy} onPress={() => setRemoving(false)} />
            </>
          ) : (
            <Button title="移除猫咪档案" variant="secondary" disabled={removeBusy} onPress={() => setRemoving(true)} />
          )}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 14, lineHeight: 21, color: colors.warning },
  loading: { fontSize: 14, lineHeight: 21, color: colors.secondary },
  removeCard: { padding: 16, borderRadius: 20, backgroundColor: colors.surfaceRaised, gap: 12 },
  removeTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  removeNote: { fontSize: 14, lineHeight: 21, color: colors.secondary },
});
