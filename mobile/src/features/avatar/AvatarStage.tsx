import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { api } from '../../core/api/api';
import { type ActionMap } from './action-map';
import { loadActionMap } from './action-map-client';
import { getAssetStore } from './asset-store';
import { type AvatarView, type PlaceholderManifest } from './avatar';
import { ApiError } from '../../core/api/session';
import { pollTask, type TaskSnapshot } from '../../core/tasks/task-poller';
import { AvatarPlayer, type EmotionEvent, type HealthInput } from './AvatarPlayer';
import { colors } from '../../shared/ui/theme';

export interface Submission {
  taskId: string;
  placeholder: PlaceholderManifest;
}

// 分身就绪度：unknown = 还在查，missing = 还没做过，pending = 生成中，ready = 可用。
export type AvatarReadiness = 'unknown' | 'missing' | 'pending' | 'ready';

// 首页分身舞台：提交后立即播放占位首帧（AC-03-1），轮询任务，播放交给 AvatarPlayer。
// health 由 T08 健康 store 接线；当前首页无健康数据时按 normal 待机。
export function AvatarStage({ pet, submission, health, emotionEvent, style, onReadiness }: {
  pet: { id: number; name: string };
  submission?: Submission;
  health?: HealthInput | null;
  emotionEvent?: EmotionEvent | null;
  style?: StyleProp<ViewStyle>;
  onReadiness?: (state: AvatarReadiness) => void;
}) {
  const focused = useIsFocused();
  const [fetched, setFetched] = useState<AvatarView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<{ taskId: string; text: string } | null>(null);
  const [map, setMap] = useState<ActionMap | null>(null);
  const polling = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      polling.current?.abort();
      polling.current = null;
    };
  }, []);

  // 动作映射：挂载/回前台/每 60s 比对版本更新（AC-04-4 免发版生效），离线用缓存。
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const store = await getAssetStore();
        const next = await loadActionMap(signal => api.authorized('/config/action-map', { signal }), store.kv);
        if (!cancelled && next) setMap(next);
      } catch { /* 保持现有映射或 idle 待机 */ }
    };
    void refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 60000);
    return () => { cancelled = true; sub.remove(); clearInterval(timer); };
  }, []);

  const fetchAvatar = useCallback(async (signal?: AbortSignal): Promise<AvatarView | null> => {
    try {
      return await api.authorized<AvatarView>(`/pets/${pet.id}/avatar`, { signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }, [pet.id]);

  const track = useCallback(async (taskId: string) => {
    polling.current?.abort();
    const controller = new AbortController();
    polling.current = controller;
    try {
      const outcome = await pollTask(taskId, 'avatar_batch', {
        fetchTask: (id, signal) => api.authorized<TaskSnapshot>(`/tasks/${id}`, { signal }),
        signal: controller.signal,
        isVisible: () => AppState.currentState === 'active',
      });
      if (!mounted.current || polling.current !== controller || outcome.kind === 'aborted') return;
      if (outcome.kind === 'timeout') { setNotice({ taskId, text: '生成时间较长，后台仍在继续，可稍后回来查看。' }); return; }
      if (outcome.task.status !== 'succeeded') { setNotice({ taskId, text: '分身生成失败，可在下方上传卡片重试。' }); return; }
      const view = await fetchAvatar(controller.signal);
      if (!mounted.current || polling.current !== controller) return;
      setFetched(view);
      setNotice({ taskId, text: view?.usable ? `分身已就绪（${view.ready_count}/7 个动作）。` : `仅 ${view?.ready_count ?? 0}/7 个动作就绪，暂不可用。` });
    } catch {
      if (mounted.current && polling.current === controller) setNotice({ taskId, text: '查询生成进度失败，请稍后重试。' });
    }
  }, [fetchAvatar]);

  // 回到本屏时重取一次：在「分身与分享」页传完照片回来，舞台能立刻切到新分身。
  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    fetchAvatar(controller.signal).then(view => {
      if (!mounted.current) return;
      setFetched(view);
      setLoaded(true);
      if (view && (view.status === 'pending' || view.status === 'running')) void track(view.task_id);
    }).catch(() => { /* 读取失败时保持静态底图兜底，就绪度留作 unknown */ });
    return () => controller.abort();
  }, [fetchAvatar, track, focused]);

  useEffect(() => {
    if (submission) void Promise.resolve().then(() => track(submission.taskId));
  }, [submission, track]);

  // 提交后立即用占位清单渲染（无需等待额外请求）；同任务的服务端结果到达后切换。
  const avatar: AvatarView | null = submission
    ? (fetched?.task_id === submission.taskId ? fetched : {
        task_id: submission.taskId, status: 'pending', body_type: submission.placeholder.body_type,
        base_image: null, clips: {}, ready_count: 0, usable: false, placeholder_manifest: submission.placeholder,
      })
    : fetched;
  const caption = notice && avatar && notice.taskId === avatar.task_id ? notice.text
    : avatar && (avatar.status === 'pending' || avatar.status === 'running') ? '分身生成中…' : '';

  // 把就绪度交给宿主页：首页据此决定是否提醒用户去做第一个数字分身。
  // 查询未回来时是 unknown，避免有分身的用户看到「去做分身」闪一下。
  const readiness: AvatarReadiness = avatar ? (avatar.usable ? 'ready' : 'pending')
    : !submission && !loaded ? 'unknown' : 'missing';
  const readinessHandler = useRef(onReadiness);
  useEffect(() => { readinessHandler.current = onReadiness; }, [onReadiness]);
  useEffect(() => { readinessHandler.current?.(readiness); }, [readiness]);

  return (
    <View style={[styles.stage, style]}>
      <AvatarPlayer pet={pet} avatar={avatar} map={map} health={health} emotionEvent={emotionEvent} />
      {caption ? <Text accessibilityLiveRegion="polite" style={styles.caption}>{caption}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { width: '54%', maxWidth: 160, marginTop: 5, marginBottom: 2 },
  caption: { fontSize: 11, lineHeight: 16, color: colors.secondary, textAlign: 'center' },
});
