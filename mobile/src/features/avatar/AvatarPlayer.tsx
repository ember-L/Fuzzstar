// 首页分身播放器（T07）：附录 C 动作联动、个人片→占位片→静态呼吸回退、
// 仅 loop 边界切换 + 300ms 淡入淡出（150ms 出 + 150ms 入）、LRU 文件缓存。
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { candidateFor, type AvatarView } from './avatar';
import { decideAction, type ActionMap } from './action-map';
import { createAssetCache } from './asset-cache';
import { getAssetStore } from './asset-store';
import { FADE_MS, initialPlayerState, reducePlayer } from './player-machine';

export interface HealthInput { state: string; events?: string }
export interface EmotionEvent { id: string; emotion: string }

const STATIC_IMAGE = require('../../../assets/figma/59f10c90466cfa3aa84c0f88478dccedc8f69565.png');

// 首屏只取生成片里宠物那一块：整帧铺进 160 宽的舞台会小得看不清。
const CROP_PX = 800;
// 裁切窗口对齐「宠物中心」而不是画面正中：这一批 960×960 的片子实测宠物包围盒
// 是 x 275–865 / y 88–884，中心 (570, 486) 比画面中心偏右约 90px；按画面正中裁
// 会把尾巴切掉。换模型或换提示词后要重测：output/playwright/bbox.py 会打印包围盒。
const CROP_FOCUS = { x: 0.594, y: 0.506 };

// 环境动作（睡觉/舔毛）不能只靠事件驱动：空闲与本地时钟要按时轮询。
const AMBIENT_TICK_MS = 4_000;

// 引用未初始化（null）时按 0 秒算：挂载瞬间还没积累空闲，不该直接睡觉。
function secondsSince(at: number | null, now: number): number {
  return at === null ? 0 : (now - at) / 1000;
}

// 读源片像素尺寸：原生从 videoTrack 直接拿（sourceLoad 之后就绪，随重渲染更新）；
// web 端 expo-video 不填 videoTrack，只能等解码出元数据后从 <video> 元素读。
function useSourceSize(player: ReturnType<typeof useVideoPlayer>, status: string, uri: string | null) {
  const [webSize, setWebSize] = useState<{ width: number; height: number } | null>(null);
  const track = player.videoTrack;
  useEffect(() => {
    if (Platform.OS !== 'web' || !uri || typeof document === 'undefined') return;
    if (status !== 'readyToPlay' && status !== 'playing') return;
    const el = Array.from(document.querySelectorAll('video'))
      .find(node => node.currentSrc === uri || node.src === uri);
    if (!el || el.videoWidth === 0 || el.videoHeight === 0) return;
    const next = { width: el.videoWidth, height: el.videoHeight };
    void Promise.resolve().then(() => setWebSize(next));
  }, [status, uri]);
  if (track && track.size.width > 0 && track.size.height > 0) return track.size;
  return webSize;
}

export function AvatarPlayer({ pet, avatar, map, health, emotionEvent }: {
  pet: { id: number; name: string };
  avatar: AvatarView | null;
  map: ActionMap | null;
  health?: HealthInput | null;
  emotionEvent?: EmotionEvent | null;
}) {
  const [machine, dispatch] = useReducer(reducePlayer, undefined, () => initialPlayerState());
  const [storeReady, setStoreReady] = useState(false);
  const [resolved, setResolved] = useState<{ key: string; uri: string } | null>(null);
  const [displayUri, setDisplayUri] = useState<string | null>(null);
  const [playerStatus, setPlayerStatus] = useState('idle');
  const cache = useRef<ReturnType<typeof createAssetCache> | null>(null);
  const counters = useRef<Record<string, number>>({});
  const lastActivity = useRef<number | null>(null);
  const ambientSince = useRef<number | null>(null);
  const opacity = useMemo(() => new Animated.Value(1), []);
  const breath = useMemo(() => new Animated.Value(1), []);
  const switching = useRef(false);
  const prevTime = useRef(0);
  const personalKeys = useRef<Record<string, string>>({});
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);

  const candidate = useMemo(
    () => candidateFor(machine.action, avatar, pet.id, machine.degraded),
    [machine.action, machine.degraded, avatar, pet.id],
  );

  useEffect(() => {
    let cancelled = false;
    getAssetStore().then(store => {
      if (cancelled) return;
      cache.current = createAssetCache(store.io);
      setStoreReady(true);
    }).catch(() => { /* 存储不可用时走远端/静态兜底 */ });
    return () => { cancelled = true; };
  }, []);

  // 健康待机联动（AC-04-4）：observe/vet/urgent → sick，一个 loop 边界内切换。
  useEffect(() => {
    const now = Date.now();
    const decision = decideAction(map, {
      health: health ?? { state: 'normal' },
      idleFor: secondsSince(lastActivity.current, now),
      ambientFor: secondsSince(ambientSince.current, now),
      now,
    }, counters.current);
    void Promise.resolve().then(() => dispatch({ type: 'standby', action: decision.action }));
  }, [map, health]);

  // 聊天情绪一次性触发（T11 接线）：id 变化即新事件。
  useEffect(() => {
    if (!emotionEvent) return;
    const decision = decideAction(map, { emotion: emotionEvent.emotion }, counters.current);
    if (decision.source !== 'chat_emotion') return;
    counters.current.chat_emotion = (counters.current.chat_emotion ?? 0) + 1;
    lastActivity.current = Date.now();
    ambientSince.current = lastActivity.current;
    void Promise.resolve().then(() => dispatch({ type: 'request', action: decision.action, oneShot: true }));
  }, [emotionEvent, map]);

  const interact = (gesture: 'tap' | 'long_press') => {
    const decision = decideAction(map, { gesture }, counters.current);
    if (decision.source !== 'interaction') return;
    counters.current.interaction = (counters.current.interaction ?? 0) + 1;
    lastActivity.current = Date.now();
    ambientSince.current = lastActivity.current;
    dispatch({ type: 'request', action: decision.action, oneShot: true });
  };

  // 环境动作：只在待机/睡觉态按空闲时长和本地时钟重新判定，避免打断交互与一次性动作。
  useEffect(() => {
    const timer = setInterval(() => {
      if (machine.action !== 'idle' && machine.action !== 'sleep') return;
      const now = Date.now();
      const decision = decideAction(map, {
        health: health ?? { state: 'normal' },
        idleFor: secondsSince(lastActivity.current, now),
        ambientFor: secondsSince(ambientSince.current, now),
        now,
      }, counters.current);
      if (decision.source !== 'ambient') return;
      if (decision.action === machine.action) return;
      if (decision.oneShot) {
        ambientSince.current = now;
        dispatch({ type: 'request', action: decision.action, oneShot: true });
      } else {
        dispatch({ type: 'standby', action: decision.action });
      }
    }, AMBIENT_TICK_MS);
    return () => clearInterval(timer);
  }, [map, health, machine.action]);

  // 个人片版本到达/更新 → 下一 loop 边界无缝替换（AC-03-5），并清除该动作降级。
  useEffect(() => {
    if (!avatar) return;
    for (const [action, clip] of Object.entries(avatar.clips)) {
      if (clip.status !== 'ready' || !clip.url) continue;
      const key = clip.version_id ?? 'v0';
      if (personalKeys.current[action] === key) continue;
      personalKeys.current[action] = key;
      void Promise.resolve().then(() => dispatch({ type: 'upgrade', action }));
    }
  }, [avatar]);

  // 解析当前动作候选：缓存命中/下载；失败沿回退链降级（AC-03-6 不白屏）。
  useEffect(() => {
    if (candidate.kind === 'static' || !candidate.key || !candidate.url) {
      void Promise.resolve().then(() => setResolved(null));
      return;
    }
    if (!storeReady || !cache.current) return;
    let cancelled = false;
    const key = candidate.key;
    const kind = candidate.kind;
    cache.current.resolve(key, candidate.url).then(asset => {
      if (cancelled) return;
      if (asset) setResolved({ key, uri: asset.uri });
      else dispatch({ type: 'error', kind });
    }).catch(() => {
      if (!cancelled) dispatch({ type: 'error', kind });
    });
    return () => { cancelled = true; };
  }, [candidate, storeReady]);

  // 错误降级立即切换；静态兜底时没有 loop 可等，pending 立即生效。
  useEffect(() => {
    if (machine.urgent || (machine.pending && candidate.kind === 'static' && !machine.fading)) {
      void Promise.resolve().then(() => dispatch({ type: 'loopEnd' }));
    }
  }, [machine.urgent, machine.pending, machine.fading, candidate.kind]);

  const player = useVideoPlayer(displayUri, setup => { setup.loop = true; setup.muted = true; });
  const sourceSize = useSourceSize(player, playerStatus, displayUri);
  // 只铺 CROP_PX 见方的那块：源片按 max(舞台宽,高)/CROP_PX 放大，
  // 让宠物中心（CROP_FOCUS）落在舞台中心，溢出被 clip 容器裁掉。
  const crop = useMemo(() => {
    if (!sourceSize || !box || box.width === 0 || box.height === 0) return null;
    const scale = Math.max(box.width, box.height) / CROP_PX;
    const width = sourceSize.width * scale;
    const height = sourceSize.height * scale;
    return {
      position: 'absolute' as const,
      left: box.width / 2 - sourceSize.width * CROP_FOCUS.x * scale,
      top: box.height / 2 - sourceSize.height * CROP_FOCUS.y * scale,
      width,
      height,
    };
  }, [sourceSize, box]);

  useEffect(() => {
    prevTime.current = 0;
    const statusSub = player.addListener('statusChange', ({ status }) => {
      setPlayerStatus(status);
      // 换源会让原生/web 播放器重新 loading 并丢掉先前的 play()（web 上表现为
      // AbortError: play() interrupted by a new load request），所以在每次就绪时补一次起播。
      if (status === 'readyToPlay' && AppState.currentState === 'active') player.play();
      if (status === 'error') dispatch({ type: 'error', kind: candidate.kind });
    });
    // loop 回绕检测：只在完整播放一圈后触发切换，动作中途不穿帮。
    const timeSub = player.addListener('timeUpdate', ({ currentTime }) => {
      const prev = prevTime.current;
      prevTime.current = currentTime;
      if (prev > 0.5 && currentTime < prev - 0.3) dispatch({ type: 'loopEnd' });
    });
    return () => { statusSub.remove(); timeSub.remove(); };
  }, [player, candidate.kind]);

  useEffect(() => {
    // 起播交给 statusChange 的 readyToPlay（换源后 play() 会被新加载打断）；
    // 这里只处理前后台切换：回前台补一次 play()。
    const sync = () => {
      if (AppState.currentState !== 'active') { player.pause(); return; }
      if (displayUri !== null && player.status === 'readyToPlay') player.play();
    };
    const sub = AppState.addEventListener('change', sync);
    return () => { sub.remove(); player.pause(); };
  }, [player, displayUri]);

  // 淡出 150ms → 换源 → 就绪后淡入 150ms（合计 300ms，仅 loop 边界/降级触发）。
  useEffect(() => {
    if (!machine.fading || switching.current) return;
    const target = candidate.kind === 'static' ? null
      : resolved && resolved.key === candidate.key ? resolved.uri : candidate.url;
    if (target === displayUri) { dispatch({ type: 'fadeDone' }); return; }
    switching.current = true;
    Animated.timing(opacity, { toValue: 0, duration: FADE_MS / 2, useNativeDriver: true }).start(() => {
      if (target !== null) setPlayerStatus('idle'); // 等新源就绪后再淡入，避免空帧
      setDisplayUri(target);
    });
  }, [machine.fading, candidate, resolved, displayUri, opacity]);

  // 首次起播：静态兜底画面上缓存就绪后淡入占位/个人片（AC-03-1 提交后 5s 内首帧）。
  useEffect(() => {
    if (switching.current || machine.fading || displayUri !== null) return;
    if (!resolved || resolved.key !== candidate.key || candidate.kind === 'static') return;
    switching.current = true;
    const uri = resolved.uri;
    Animated.timing(opacity, { toValue: 0, duration: FADE_MS / 2, useNativeDriver: true }).start(() => {
      setPlayerStatus('idle');
      setDisplayUri(uri);
    });
  }, [resolved, candidate, displayUri, machine.fading, opacity]);

  useEffect(() => {
    if (!switching.current) return;
    if (displayUri !== null && playerStatus !== 'readyToPlay' && playerStatus !== 'playing') return;
    Animated.timing(opacity, { toValue: 1, duration: FADE_MS / 2, useNativeDriver: true }).start(() => {
      switching.current = false;
      dispatch({ type: 'fadeDone' });
    });
  }, [displayUri, playerStatus, opacity]);

  // 静态兜底呼吸缩放（F03-6）。
  useEffect(() => {
    if (displayUri !== null) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(breath, { toValue: 1.03, duration: 1200, useNativeDriver: true }),
      Animated.timing(breath, { toValue: 1, duration: 1200, useNativeDriver: true }),
    ]));
    loop.start();
    return () => { loop.stop(); breath.setValue(1); };
  }, [displayUri, breath]);

  return (
    <Pressable
      style={styles.stage}
      onPress={() => interact('tap')}
      onLongPress={() => interact('long_press')}
      accessibilityLabel={`${pet.name}的分身，点按或长按互动`}
      accessibilityRole="image"
    >
      <Animated.View
        style={[styles.mediaWrap, { opacity }]}
        onLayout={event => {
          const { width, height } = event.nativeEvent.layout;
          setBox(prev => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
        }}
      >
        {displayUri ? (
          <View style={styles.clip}>
            <VideoView player={player} style={crop ?? styles.media} contentFit={crop ? 'fill' : 'contain'} nativeControls={false} />
          </View>
        ) : (
          <Animated.Image source={STATIC_IMAGE} style={[styles.media, { transform: [{ scale: breath }] }]} />
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1 },
  mediaWrap: { width: '100%', flex: 1 },
  clip: { flex: 1, overflow: 'hidden' },
  media: { width: '100%', height: '100%' },
});
