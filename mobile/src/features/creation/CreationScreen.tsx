import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { PageHeader } from '../../shared/ui/PageHeader';
import { EntryRow } from '../../shared/ui/EntryRow';
import { AvatarStage } from '../avatar/AvatarStage';
import { PhotoUpload } from '../avatar/PhotoUpload';
import { GifExport } from '../avatar/GifExport';
import { api } from '../../core/api/api';
import { canUse, type QuotaSnapshot } from '../account/quota';
import { type Pet } from '../pets/pets';
import { colors, spacing, typography } from '../../shared/ui/theme';

// 分身与分享：宠物的 2.5D 分身预览、照片上传（7 个动作素材）与 GIF 导出集中在一页，
// 首页只保留一个入口，避免和「动作工作台」重复；进阶的短视频生成仍走 /studio。
export default function CreationScreen() {
  const { petId } = useLocalSearchParams<{ petId: string }>();
  const router = useRouter();
  const [pet, setPet] = useState<Pet>();
  const [quota, setQuota] = useState<QuotaSnapshot>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    api.authorized<Pet>(`/pets/${petId}`)
      .then(value => { if (active) { setPet(value); setError(''); } })
      .catch(() => { if (active) setError('暂时无法加载这只猫咪的档案，请返回重试。'); });
    api.authorized<QuotaSnapshot>('/quota').then(snapshot => { if (active) setQuota(snapshot); }).catch(() => {});
    return () => { active = false; };
  }, [petId]);

  return (
    <Screen>
      <PageHeader title="分身与分享" />
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      {!pet && !error ? <Text style={styles.loading}>档案加载中…</Text> : null}
      {pet ? (
        <>
          <View style={styles.preview}>
            <View style={styles.previewMedia}>
              <AvatarStage key={`${pet.id}-${refresh}`} pet={pet} style={styles.avatarStage} />
            </View>
            <Text style={styles.previewNote}>分身会随聊天的情绪换动作，待机时安静呼吸。</Text>
          </View>
          <PhotoUpload key={pet.id} pet={pet} quotaExhausted={!canUse(quota, 'avatar_gen')}
            onSubmitted={() => setRefresh(value => value + 1)} />
          <GifExport key={`gif-${pet.id}`} pet={pet} />
          <EntryRow icon="arrowUp" title="进阶：2.5D 动作视频"
            subtitle="用生图和视频模型再生成 3 秒短片"
            onPress={() => router.push('/studio')} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 14, lineHeight: 21, color: colors.warning },
  loading: { fontSize: 14, lineHeight: 21, color: colors.secondary },
  preview: { alignItems: 'center', gap: spacing.s2, paddingVertical: spacing.s4, paddingHorizontal: spacing.s4, backgroundColor: colors.heroBg, borderRadius: 20 },
  // 静态分身底图是 234×282（约 0.83），舞台按同比例留白，避免 cover 裁掉头顶。
  previewMedia: { height: 193, width: 160 },
  avatarStage: { width: 160, maxWidth: 160, height: 193, marginTop: 0, marginBottom: 0 },
  previewNote: { ...typography.caption, color: colors.secondary, textAlign: 'center' },
});
