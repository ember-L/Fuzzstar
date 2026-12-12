import { File } from 'expo-file-system';
import { launchImageLibraryAsync, UIImagePickerPreferredAssetRepresentationMode } from 'expo-image-picker';
import { useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { AppState, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { TextField } from '../../shared/ui/TextField';
import { api } from '../../core/api/api';
import { ACTION_LABELS, GIF_ACTIONS } from '../avatar/gif-export';
import { ApiError } from '../../core/api/session';
import { readStudioDraft, saveStudioDraft, studioAsset, studioJSON, type StudioDraft } from './studio';
import { colors, radius, typography } from '../../shared/ui/theme';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/bmp'];
const STUDIO_ACTIONS = [...GIF_ACTIONS, 'groom', 'sleep'] as const;
const STUDIO_ACTION_LABELS: Record<string, string> = { ...ACTION_LABELS, groom: '舔毛', sleep: '睡觉' };
const INTERVAL = 15_000;
const POLL_LIMIT = 10 * 60_000;
const errorText = (error: unknown, fallback: string) => error instanceof ApiError ? error.message : fallback;

function useStudioAsset(kind: 'portrait' | 'video', id?: string) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ id: string; media?: Awaited<ReturnType<typeof studioAsset>>; error?: string }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let dispose: (() => void) | undefined;
    void studioAsset(kind, id, controller.signal).then(media => {
      if (controller.signal.aborted) media.dispose();
      else { dispose = media.dispose; setResult({ id, media }); }
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ id, error: errorText(error, '无法读取作品，请重试。') });
    });
    return () => { controller.abort(); dispose?.(); };
  }, [kind, id, revision]);
  return { ...(result?.id === id ? result : undefined), retry: () => { setResult(undefined); setRevision(n => n + 1); } };
}

function PreviewVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} style={styles.preview} contentFit="contain" nativeControls />;
}

function StudioFlow({ owner, initial }: { owner: number; initial: StudioDraft }) {
  const [draft, setDraft] = useState(initial);
  const [photo, setPhoto] = useState<{ file: Blob; uri: string; mime: string }>();
  const [description, setDescription] = useState('');
  const [action, setAction] = useState<(typeof STUDIO_ACTIONS)[number]>('idle');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [storageWarning, setStorageWarning] = useState(false);
  const [check, setCheck] = useState(0);
  const [progress, setProgress] = useState<{ job: string; state: string; message: string }>();
  const operation = useRef<AbortController | null>(null);
  const portrait = useStudioAsset('portrait', draft.portrait);
  const status = progress?.job === draft.job ? progress : undefined;
  const video = useStudioAsset('video', status?.state === 'SUCCEEDED' ? draft.job : undefined);
  const { job, startedAt } = draft;

  useEffect(() => () => { operation.current?.abort(); }, []);
  useEffect(() => () => { if (Platform.OS === 'web' && photo) URL.revokeObjectURL(photo.uri); }, [photo]);
  useEffect(() => {
    const currentJob = job;
    if (!currentJob) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + POLL_LIMIT;
    async function poll(currentJob: string) {
      if (controller.signal.aborted) return;
      if (Date.now() >= deadline) {
        setProgress({ job: currentJob, state: 'PAUSED', message: '视频仍在后台处理，可以继续查询。' });
        return;
      }
      if (AppState.currentState === 'active' || Platform.OS === 'web') {
        try {
          const data = await api.authorized<{ status: string; detail?: string }>('/studio/jobs/status', studioJSON({ job: currentJob }, controller.signal));
          if (controller.signal.aborted) return;
          const elapsed = Math.max(0, Math.floor((Date.now() - (startedAt ?? Date.now())) / 1000));
          const pending = data.status === 'PENDING' || data.status === 'RUNNING';
          const label = data.status === 'PENDING' ? '正在排队' : '正在生成视频';
          setProgress({ job: currentJob, state: data.status,
            message: pending ? `${label} · 已用时 ${Math.floor(elapsed / 60)} 分 ${elapsed % 60} 秒`
              : data.status === 'SUCCEEDED' ? '动作视频已生成' : data.detail ?? '视频未能生成。' });
          if (!pending) return;
        } catch (error) {
          if (controller.signal.aborted) return;
          const stop = error instanceof ApiError && [401, 403, 404].includes(error.status);
          setProgress({ job: currentJob, state: stop ? 'STOPPED' : 'RETRYING',
            message: errorText(error, '暂时无法查询，正在重试；不会重复提交生成。') });
          if (stop) return;
        }
      }
      timer = setTimeout(() => void poll(currentJob), INTERVAL);
    }
    void poll(currentJob);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [job, startedAt, check]);

  async function update(next: StudioDraft) {
    setDraft(next);
    try { await saveStudioDraft(owner, next); }
    catch { setStorageWarning(true); }
  }

  async function run(label: string, fallback: string, work: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(label);
    setNotice('');
    try { await work(controller.signal); }
    catch (error) { if (!controller.signal.aborted) setNotice(errorText(error, fallback)); }
    finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy('');
    }
  }

  function pickPhoto() {
    return run('正在选择照片…', '无法读取照片，请选择 JPG、PNG、WebP 或 BMP。', async signal => {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1,
        preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible });
      if (result.canceled || signal.aborted) return;
      const asset = result.assets[0];
      const file = asset.file ?? new File(asset.uri);
      const mime = (file.type || asset.mimeType || '').replace(/^image\/x-ms-bmp$/, 'image/bmp');
      if (!PHOTO_TYPES.includes(mime) || file.size <= 0 || file.size > 10 * 1024 * 1024) {
        if (Platform.OS === 'web') URL.revokeObjectURL(asset.uri);
        setNotice('请选择 10 MB 以内的 JPG、PNG、WebP 或 BMP 照片。');
        return;
      }
      setPhoto({ file, uri: asset.uri, mime });
    });
  }

  function generatePortrait() {
    if (!photo) return;
    return run('正在生成形象，请保持页面开启…', '未收到形象生成结果，请勿立即重复提交。', async signal => {
      const { portrait } = await api.authorized<{ portrait: string }>('/studio/portrait', {
        method: 'POST', body: photo.file, signal,
        headers: { 'Content-Type': photo.mime, 'X-Studio-Description': encodeURIComponent(description.trim()) },
      });
      if (!signal.aborted) { setPhoto(undefined); await update({ portrait }); }
    });
  }

  function generateVideo() {
    if (!draft.confirmed || !draft.portrait) return;
    return run('正在提交视频任务…', '未收到视频生成确认，请勿立即重复提交。', async signal => {
      const { job } = await api.authorized<{ job: string }>('/studio/jobs', studioJSON({ portrait: draft.portrait, action }, signal));
      await update({ portrait: draft.portrait, confirmed: true, job, startedAt: Date.now() });
    });
  }

  function exportAsset(media: NonNullable<typeof video.media>) {
    return run('正在准备导出…', '无法导出文件，请稍后再试。', async () => {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = media.uri;
        link.download = media.filename;
        link.click();
      } else if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(media.uri, { mimeType: media.mime, dialogTitle: '保存或分享作品' });
      } else {
        setNotice('当前设备不支持系统分享。');
      }
    });
  }

  const generating = !!job && (!status || ['PENDING', 'RUNNING', 'RETRYING', 'PAUSED'].includes(status.state));
  return <>
    <Card label="01 / 宠物形象" title="从一张照片开始" style={styles.card}>
      <Text style={styles.note}>请选择你有权上传的宠物照片，尽量拍到全身。照片将发送给百炼生成 AI 形象。</Text>
      {photo ? <Image source={{ uri: photo.uri }} accessibilityLabel="已选宠物照片" style={styles.preview} resizeMode="contain" /> : null}
      <Button title={photo ? '重新选择照片' : '选择宠物照片'} variant="secondary" disabled={!!busy || generating} onPress={() => void pickPhoto()} />
      {photo ? <>
        <TextField accessibilityLabel="补充描述（选填）" placeholder="补充毛色或外形（选填）" maxLength={200}
          value={description} onChangeText={setDescription} editable={!busy && !generating} />
        <Button title="生成 2.5D 形象" disabled={!!busy || generating} onPress={() => void generatePortrait()} />
        <Button title="取消选择" variant="secondary" disabled={!!busy || generating} onPress={() => setPhoto(undefined)} />
      </> : null}
    </Card>
    {draft.portrait ? <Card label="02 / 形象预览" title="确认这张形象" style={styles.card}>
      {portrait.media ? <>
        <Image source={{ uri: portrait.media.uri }} accessibilityLabel="生成的 2.5D 宠物形象" style={styles.preview} resizeMode="contain" />
        <Button title="导出形象 PNG" variant="secondary" disabled={!!busy} onPress={() => void exportAsset(portrait.media!)} />
        {draft.confirmed ? <Text style={styles.note}>已确认，此形象将用作视频首帧。</Text>
          : <Button title="确认并选择动作" disabled={!!busy || !!photo} onPress={() => void update({ portrait: draft.portrait, confirmed: true })} />}
      </> : portrait.error ? <>
        <Text accessibilityLiveRegion="polite" style={styles.note}>{portrait.error}</Text>
        <Button title="重新加载形象" variant="secondary" onPress={portrait.retry} />
      </> : <Text style={styles.note}>正在加载形象…</Text>}
    </Card> : null}
    {draft.confirmed ? <Card label="03 / 动作视频" title="让它动起来" style={styles.card}>
      <Text style={styles.note}>选择一个动作。视频约 3 秒，带 AI 标识。</Text>
      <View style={styles.actions}>
        {STUDIO_ACTIONS.map(item => <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: action === item, disabled: generating || !!busy }}
          disabled={generating || !!busy} onPress={() => setAction(item)} style={[styles.chip, action === item && styles.selected]}>
          <Text style={styles.chipText}>{STUDIO_ACTION_LABELS[item]}</Text>
        </Pressable>)}
      </View>
      <Button title="生成动作视频" disabled={generating || !!busy || !!photo || !portrait.media} onPress={() => void generateVideo()} />
      {job ? <Text accessibilityLiveRegion="polite" style={styles.note}>{status?.message ?? '正在查询视频任务…'}</Text> : null}
      {status && ['PAUSED', 'RETRYING', 'STOPPED'].includes(status.state) ? <Button title="继续查询" variant="secondary"
        onPress={() => { setProgress(undefined); setCheck(n => n + 1); }} /> : null}
      {video.media ? <>
        <PreviewVideo key={video.media.uri} uri={video.media.uri} />
        <Button title="导出并分享 MP4" variant="secondary" disabled={!!busy} onPress={() => void exportAsset(video.media!)} />
      </> : video.error ? <>
        <Text accessibilityLiveRegion="polite" style={styles.note}>{video.error}</Text>
        <Button title="重新加载视频" variant="secondary" onPress={video.retry} />
      </> : status?.state === 'SUCCEEDED' ? <Text style={styles.note}>正在加载视频预览…</Text> : null}
    </Card> : null}
    {busy || notice || storageWarning ? <Text accessibilityLiveRegion="polite" style={styles.note}>
      {busy || notice || '暂时无法保存进度，请在离开页面前导出作品。'}
    </Text> : null}
  </>;
}

export default function StudioScreen() {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [session, setSession] = useState<{ owner: number; draft: StudioDraft }>();
  const [error, setError] = useState<{ message: string; account: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    void api.authorized<{ owner: number }>('/studio', { signal: controller.signal }).then(async ({ owner }) => {
      const draft = await readStudioDraft(owner).catch(() => ({}));
      if (!controller.signal.aborted) setSession({ owner, draft });
    }).catch(cause => {
      if (!controller.signal.aborted) setError({ message: errorText(cause, '无法连接动作工作台，请稍后重试。'),
        account: cause instanceof ApiError && (cause.status === 401 || cause.code === 'CONSENT_REQUIRED') });
    });
    return () => controller.abort();
  }, [attempt]);
  return <Screen adjustForKeyboard>
    <Button title="返回" variant="secondary" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
    <Text accessibilityRole="header" style={styles.title}>动作工作台</Text>
    <Text style={styles.note}>生成宠物的 2.5D 形象和动作视频，不会替换现有分身。</Text>
    {session ? <StudioFlow key={session.owner} owner={session.owner} initial={session.draft} /> : error ? <>
      <Text accessibilityLiveRegion="polite" style={styles.note}>{error.message}</Text>
      <Button title={error.account ? '前往「我的」' : '重试'} onPress={() => {
        if (error.account) router.replace('/(tabs)/profile');
        else { setError(undefined); setAttempt(n => n + 1); }
      }} />
    </> : <Text style={styles.note}>正在加载工作台…</Text>}
  </Screen>;
}

const styles = StyleSheet.create({
  title: { ...typography.pageTitle, color: colors.onBrand },
  note: { ...typography.caption, color: colors.secondary },
  card: { gap: 12 },
  preview: { width: '100%', aspectRatio: 1, borderRadius: radius.md, backgroundColor: colors.heroBg },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: 'transparent', backgroundColor: colors.background },
  selected: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  chipText: { ...typography.caption, color: colors.accent },
});
