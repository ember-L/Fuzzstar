import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../shared/ui/Button';
import { TextField } from '../../shared/ui/TextField';
import { api } from '../../core/api/api';
import { draftFromPet, emptyDraft, type Pet, type PetDraft } from './pets';
import { colors } from '../../shared/ui/theme';

// 猫咪档案新建/编辑共用表单。保存成功后由页面决定返回（列表靠 useFocusEffect 刷新）。
export function PetForm({ initial, onSaved, onCancel }: { initial?: Pet; onSaved: () => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<PetDraft>(initial ? draftFromPet(initial) : emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (busy || !draft.name.trim()) return;
    setBusy(true); setError('');
    try {
      const birthday = draft.birth_date.trim();
      if (birthday && !/^\d{4}-\d{2}-\d{2}$/.test(birthday)) throw new Error('请输入 YYYY-MM-DD 格式的生日，未知可留空');
      const body = { ...draft, name: draft.name.trim(), breed: draft.breed.trim() || null, birth_date: birthday || null };
      await api.authorized<Pet>(initial ? `/pets/${initial.id}` : '/pets', {
        method: initial ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : '暂时无法保存，请稍后重试');
    } finally { setBusy(false); }
  };

  return (
    <View style={styles.formCard}>
      <Text style={styles.formTitle}>{initial ? `编辑 · ${initial.name}` : '新建猫咪档案'}</Text>
      <TextField accessibilityLabel="猫咪名字" value={draft.name} onChangeText={name => setDraft(prev => ({ ...prev, name }))} placeholder="猫咪名字（必填）" maxLength={64} editable={!busy} style={styles.cardInput} />
      <TextField accessibilityLabel="猫咪品种" value={draft.breed} onChangeText={breed => setDraft(prev => ({ ...prev, breed }))} placeholder="品种（可不填）" maxLength={64} editable={!busy} style={styles.cardInput} />
      <TextField accessibilityLabel="猫咪生日，年-月-日" value={draft.birth_date} onChangeText={birth_date => setDraft(prev => ({ ...prev, birth_date }))} placeholder="生日 YYYY-MM-DD（可不填）" maxLength={10} editable={!busy} style={styles.cardInput} />
      <View style={styles.chips}>
        {([['unknown', '性别未知'], ['male', '弟弟'], ['female', '妹妹']] as const).map(([value, label]) => (
          <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: draft.sex === value }} disabled={busy}
            onPress={() => setDraft(prev => ({ ...prev, sex: value }))} style={[styles.chip, draft.sex === value && styles.chipActive]}>
            <Text style={styles.chipText}>{draft.sex === value ? '✓ ' : ''}{label}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: draft.neutered }} disabled={busy}
        onPress={() => setDraft(prev => ({ ...prev, neutered: !prev.neutered }))} style={[styles.chip, draft.neutered && styles.chipActive]}>
        <Text style={styles.chipText}>{draft.neutered ? '✓ 已绝育' : '标记已绝育'}</Text>
      </Pressable>
      <Text style={styles.fieldLabel}>体型（影响分身占位片选择）</Text>
      <View style={styles.chips}>
        {([['slim', '偏瘦'], ['standard', '标准'], ['chubby', '偏胖']] as const).map(([value, label]) => (
          <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: draft.body_type === value }} disabled={busy}
            onPress={() => setDraft(prev => ({ ...prev, body_type: value }))} style={[styles.chip, draft.body_type === value && styles.chipActive]}>
            <Text style={styles.chipText}>{draft.body_type === value ? '✓ ' : ''}{label}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      <Button title={initial ? '保存猫咪档案' : '添加猫咪'} busy={busy} disabled={!draft.name.trim()} onPress={() => void save()} />
      <Button title="取消" variant="secondary" disabled={busy} onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  formCard: { padding: 16, borderRadius: 20, backgroundColor: colors.surfaceRaised, gap: 12 },
  formTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  cardInput: { backgroundColor: colors.background },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 12, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: colors.background },
  chipActive: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  chipText: { fontSize: 14, lineHeight: 21, color: colors.text },
  fieldLabel: { fontSize: 12, color: colors.secondary },
  error: { fontSize: 14, lineHeight: 21, color: colors.warning },
});
