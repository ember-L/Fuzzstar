import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { Button } from '../../shared/ui/Button';
import { PageHeader } from '../../shared/ui/PageHeader';
import { Icon } from '../../shared/ui/Icon';
import { api } from '../../core/api/api';
import { cancelPetRechecks } from '../reminders/notifications';
import { MediaUploadError, uploadMedia } from '../../core/api/photo-upload';
import { buildPayload, emptyForm, mediaLimitError, missingFields, type ScreeningForm, type SymptomsConfig } from './screening';
import { ApiError } from '../../core/api/session';
import { colors, radius, spacing, typography } from '../../shared/ui/theme';

const SPIRIT_LABELS: Record<string, string> = { normal: '精神正常', slightly_down: '轻度沉郁', markedly_down: '明显沉郁' };
const APPETITE_LABELS: Record<string, string> = { normal: '食欲正常', decreased: '食欲下降', refused: '拒食' };
const DURATION_LABELS: Record<string, string> = { '<2h': '不到 2 小时', '2-12h': '2–12 小时', '12-24h': '12–24 小时', '>24h': '超过 24 小时' };
const FREQUENCY_LABELS: Record<string, string> = { '1': '1 次', '2-3': '2–3 次', '4-6': '4–6 次', '>6': '超过 6 次' };

const MAX_PHOTOS = 3;
const MAX_VIDEOS = 1;
const DISCLAIMER_TEXT = '初筛结果仅供日常健康管理参考，不替代专业兽医诊断。';

type PendingMedia = { key: string; kind: 'photo' | 'video'; uri: string; file: Blob };

// 分步问卷：一屏只问一件事。勾了身体症状才多出「补充细节」，每一步都从 flow 推出来，不写死页码。
type StepId = 'mood' | 'body' | 'detail' | 'signs' | 'proof';
const STEP_TITLES: Record<StepId, string> = {
  mood: '精神和食欲',
  body: '身体症状',
  detail: '补充细节',
  signs: '紧急信号',
  proof: '留个记录',
};

// 选项 chip：选中的同时给底色、深字与符号，状态不靠颜色单独传达。
function ChoiceChip({ label, selected, danger = false, role = 'radio', onPress }: {
  label: string; selected: boolean; danger?: boolean; role?: 'radio' | 'checkbox'; onPress: () => void;
}) {
  const tone = danger ? colors.danger : colors.accent;
  // 长标签里的括号是补充说明：拆成第二行小字，主标签保持一行。
  const parenAt = label.indexOf('（');
  const main = parenAt > 0 ? label.slice(0, parenAt) : label;
  const hint = parenAt > 0 ? label.slice(parenAt) : '';
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={role === 'radio' ? { selected } : { checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        danger && styles.chipDanger,
        selected && (danger ? styles.chipDangerOn : styles.chipOn),
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.chipText, danger && { color: colors.danger }, selected && { color: tone, fontWeight: '500' }]}>
        {main}
      </Text>
      {hint ? <Text style={[styles.chipHint, danger && { color: colors.danger }]}>{hint}</Text> : null}
    </Pressable>
  );
}

// 大号选项行：每题一屏时只放 2–3 个选项，撑满宽度的行比小 chip 更好按、也更好读。
function OptionRow({ label, hint, selected, onPress }: {
  label: string; hint: string; selected: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.optionRow, selected && styles.optionRowOn, pressed && styles.pressed]}
    >
      <View style={styles.optionTexts}>
        <Text style={[styles.optionLabel, selected && { color: colors.accent, fontWeight: '600' }]}>{label}</Text>
        <Text style={styles.optionHint}>{hint}</Text>
      </View>
      <View style={[styles.tick, selected && styles.tickOn]}>
        {selected ? <Icon name="check" size={16} color={colors.onBrand} /> : null}
      </View>
    </Pressable>
  );
}

export default function ScreeningScreen() {
  const { petId } = useLocalSearchParams<{ petId: string }>();
  const router = useRouter();
  const id = Number(petId);
  const [stage, setStage] = useState<'intro' | 'steps'>('intro');
  const [stepId, setStepId] = useState<StepId>('mood');
  const [index, setIndex] = useState(0);
  const [picking, setPicking] = useState<{ code: string; part: 'duration' | 'frequency' } | null>(null);
  const [petName, setPetName] = useState('猫咪');
  const [config, setConfig] = useState<SymptomsConfig | null>(null);
  const [form, setForm] = useState<ScreeningForm>(emptyForm);
  const [pending, setPending] = useState<PendingMedia[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const shortName = petName === '猫咪' ? '猫咪' : petName;

  const loadConfig = useCallback(() => {
    api.authorized<SymptomsConfig>('/config/symptoms').then(next => { setConfig(next); setLoadFailed(false); }).catch(() => setLoadFailed(true));
  }, []);
  useEffect(() => { loadConfig(); }, [loadConfig]);
  useEffect(() => {
    api.authorized<{ name: string }>(`/pets/${id}`).then(pet => setPetName(pet.name)).catch(() => {});
  }, [id]);
  useEffect(() => () => { abortRef.current?.abort(); }, []);

  const toggleSymptom = (code: string) => {
    setForm(prev => {
      const symptoms = { ...prev.symptoms };
      if (symptoms[code]) delete symptoms[code];
      else symptoms[code] = { duration: null, frequency: null, notes: '', severe: false };
      return { ...prev, symptoms };
    });
    setPicking(null);
  };
  const patchSymptom = (code: string, patch: Partial<ScreeningForm['symptoms'][string]>) => {
    setForm(prev => ({ ...prev, symptoms: { ...prev.symptoms, [code]: { ...prev.symptoms[code], ...patch } } }));
  };
  const toggleRedline = (code: string) => {
    setForm(prev => ({ ...prev, redlineOptions: prev.redlineOptions.includes(code)
      ? prev.redlineOptions.filter(item => item !== code) : [...prev.redlineOptions, code] }));
  };

  const photoCount = pending.filter(item => item.kind === 'photo').length;
  const videoCount = pending.filter(item => item.kind === 'video').length;
  const photosFull = photoCount >= MAX_PHOTOS;
  const videosFull = videoCount >= MAX_VIDEOS;
  const selectedCodes = config ? config.symptoms.filter(spec => form.symptoms[spec.code]).map(spec => spec.code) : [];
  const redlineHit = form.redlineOptions.length > 0;
  // 紧急信号放在最后一步，提交前必须经过；所以正文问完就可以往下走了。
  const bodyDone = Boolean(form.spirit && form.appetite);

  const pickMedia = async (kind: 'photo' | 'video') => {
    if (busy) return;
    if (kind === 'photo' && photosFull) { setProblem(`存证照片最多 ${MAX_PHOTOS} 张，请先移除一张再添加。`); return; }
    if (kind === 'video' && videosFull) { setProblem(`存证视频最多 ${MAX_VIDEOS} 段，请先移除再添加。`); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: kind === 'photo' ? ['images'] : ['videos'],
      videoMaxDuration: 30,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    try {
      const response = await fetch(asset.uri);
      const raw = await response.blob();
      const type = asset.mimeType ?? (kind === 'photo' ? 'image/jpeg' : 'video/mp4');
      const file = raw.type ? raw : new Blob([raw], { type });
      setPending(prev => [...prev, { key: `${Date.now()}-${prev.length}`, kind, uri: asset.uri, file }]);
      setProblem(null);
    } catch {
      setProblem('无法读取所选文件，请重试。');
    }
  };

  const submit = async () => {
    if (!config || busy) return;
    const startMissing = missingFields(config, form);
    // 兜底：正常路径提交前已逐项补齐，这里只处理极端插队（例如回退后清空了答案）。
    if (startMissing.length > 0) { jumpToMissing(startMissing); return; }
    const limit = mediaLimitError(pending);
    if (limit) { setProblem(limit); return; }
    setBusy(true);
    setProblem(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const mediaIds: string[] = [];
      for (const item of pending) {
        mediaIds.push(await uploadMedia(id, item.file, item.kind, api.authorized, (url, init) => fetch(url, init), controller.signal));
      }
      const payload = { ...buildPayload(form), media_ids: mediaIds };
      const result = await api.authorized<{ screening_id: number }>(`/pets/${id}/screenings`, {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      // 复查完成（F06-3 / AC-10-1）：取消该猫全部待触发的复查提醒，新结果页按需重新注册。
      await cancelPetRechecks(id).catch(() => {});
      router.replace(`/screening/result/${result.screening_id}`);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError || error instanceof MediaUploadError) setProblem(error.message);
      else setProblem('提交失败，请检查网络后重试。');
      setBusy(false);
    }
  };

  // 还差点按哪一项都说得清：缺哪项就跳到哪一步，并就地展开那一题。
  const jumpToMissing = (fields: string[]) => {
    const first = fields[0] ?? '';
    if (first === 'spirit' || first === 'appetite') { enter('mood'); return; }
    const code = first.split('.')[0];
    const part = first.endsWith('.frequency') ? 'frequency' : 'duration';
    const at = selectedCodes.indexOf(code);
    enter('detail', at >= 0 ? at : 0);
    setPicking({ code, part });
  };

  const answerStep = (): { done: boolean; remaining: string[] } => {
    if (!config) return { done: false, remaining: [] };
    // 只有「精神和食欲」和「补充细节」是答题页；症状勾选、紧急信号、留证都可以直接往下走。
    if (stepId === 'body' || stepId === 'signs' || stepId === 'proof') return { done: true, remaining: [] };
    if (stepId === 'mood') {
      const remaining = [!form.spirit ? '精神状态' : '', !form.appetite ? '食欲' : ''].filter(Boolean);
      return { done: remaining.length === 0, remaining };
    }
    const code = selectedCodes[index];
    const spec = config.symptoms.find(item => item.code === code);
    const current = code ? form.symptoms[code] : undefined;
    if (!spec || !current) return { done: false, remaining: [] };
    const remaining = [
      !current.duration ? '持续时间' : '',
      spec.frequency && !current.frequency ? '发生频次' : '',
    ].filter(Boolean);
    return { done: remaining.length === 0, remaining };
  };

  const goStep = (next: number) => {
    setIndex(Math.max(0, next));
    setPicking(null);
    setProblem(null);
  };
  const enter = (next: StepId, nextIndex = 0) => {
    if (next !== stepId) setStepId(next);
    setIndex(nextIndex);
    setPicking(null);
    setProblem(null);
  };
  // 上一步：同一题型内退到上一题，题型尽头退到上一段。
  const prevStep = () => {
    if (stepId === 'mood') { setStage('intro'); setProblem(null); return; }
    if (stepId === 'body' || stepId === 'detail') {
      if (index > 0) { goStep(index - 1); return; }
      enter(stepId === 'detail' ? 'body' : 'mood');
      return;
    }
    if (stepId === 'signs') { if (selectedCodes.length > 0) { enter('detail', selectedCodes.length - 1); return; } enter('body'); return; }
    enter('signs');
  };
  const next = () => {
    const { done, remaining } = answerStep();
    if (!done) { setProblem(`还差：${remaining.join('、')}。`); return; }
    setProblem(null);
    if (stepId === 'mood') { enter('body'); return; }
    if (stepId === 'body') {
      if (selectedCodes.length === 0) { enter('signs'); return; }
      enter('detail', 0);
      return;
    }
    if (stepId === 'detail') {
      if (index + 1 < selectedCodes.length) { goStep(index + 1); return; }
      enter('signs');
      return;
    }
    if (stepId === 'proof') { void submit(); return; }
    enter('proof');
  };

  // 表单/网络问题用警示档（琥珀）表达，把红色完整留给「立即就医」这一条路径。
  const problemBlock = problem ? (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.problemBlock}>
      <Icon name="alert" size={16} color={colors.warning} />
      <Text style={styles.problemText}>{problem}</Text>
    </View>
  ) : null;

  // 入口确认屏（Figma 23:394）：对象确认＋初筛说明＋紧急提示。
  if (stage === 'intro') {
    return (
      <Screen key="intro">
        <PageHeader title="健康初筛" />
        <View style={styles.subjectCard}>
          <Image source={require('../../../assets/figma/cat-avatar.png')} style={styles.subjectAvatar} />
          <View style={styles.subjectTexts}>
            <Text style={styles.subjectLabel}>本次初筛对象</Text>
            <Text style={styles.subjectName}>{petName}</Text>
          </View>
          <View style={styles.subjectTag}><Text style={styles.subjectTagText}>当前猫咪</Text></View>
        </View>
        <Text accessibilityRole="header" style={styles.introTitle}>{petName === '猫咪' ? '花 1 分钟，看看猫咪的状态' : `花 1 分钟，看看${petName}的状态`}</Text>
        <Text style={styles.introBody}>{'会问到精神状态、食欲和身体症状。这不是诊断，而是一份能随时给兽医看的记录。'}</Text>
        <View style={styles.noteRow}>
          <Icon name="clock" size={16} color={colors.secondary} />
          <Text style={styles.noteText}>约 1 分钟 · 结果会存进健康时间线</Text>
        </View>
        {/* 红线是这套系统的例外路径：不排队、不做问卷，先说清楚怎么办。 */}
        <View style={styles.emergency}>
          <Icon name="alert" size={16} color={colors.danger} />
          <Text style={styles.emergencyText}>如果出现呼吸困难、抽搐、尿闭或外伤出血，不用做初筛，直接联系兽医或就近就医。</Text>
        </View>
        <Button title="开始健康初筛" onPress={() => { setStage('steps'); enter('mood'); }} />
        <Text style={styles.introDisclaimer}>{DISCLAIMER_TEXT}</Text>
      </Screen>
    );
  }

  if (!config) {
    return (
      <Screen>
        <PageHeader title="健康初筛" onBack={() => setStage('intro')} />
        {loadFailed ? (
          <View style={styles.card}>
            <Text style={styles.cardHint}>问卷配置没有加载成功，可能是网络问题。</Text>
            <Button title="重新加载" variant="secondary" onPress={loadConfig} />
          </View>
        ) : (
          <View style={[styles.card, styles.loadingCard]}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.cardHint}>正在加载问卷…</Text>
          </View>
        )}
      </Screen>
    );
  }

  // 步骤条按实际路径展开：勾了症状才多出「补充细节」这一页，总步数随之变化。
  const flow: StepId[] = ['mood', 'body', ...(selectedCodes.length > 0 ? (['detail'] as StepId[]) : []), 'signs', 'proof'];
  const pageNo = Math.max(0, flow.indexOf(stepId)) + 1;
  const totalPages = flow.length;
  const progress = (pageNo / totalPages) * 100;
  // 进度条右侧说这一步的规矩，而不是每屏重复同一句「约 1 分钟」。
  const stepMeta = stepId === 'mood' ? '约 1 分钟'
    : stepId === 'body' ? '可多选，也可留空'
    : stepId === 'detail' ? `${selectedCodes.length} 项待补充`
    : stepId === 'signs' ? '可跳过'
    : '最后一步';
  const answer = selectedCodes[index] ? form.symptoms[selectedCodes[index]] : undefined;
  const spec = config.symptoms.find(item => item.code === selectedCodes[index]);
  const showBandPicker = (part: 'duration' | 'frequency', bands: string[], labels: Record<string, string>, value: string | null) => (
    <View style={styles.pickerCard}>
      {bands.map(band => (
        <ChoiceChip key={band} label={labels[band] ?? band} selected={value === band}
          onPress={() => { patchSymptom(selectedCodes[index], part === 'duration' ? { duration: band } : { frequency: band }); setPicking(null); }} />
      ))}
      <Pressable accessibilityRole="button" accessibilityLabel="收起选项" onPress={() => setPicking(null)} style={styles.pickerCancel}>
        <Text style={styles.linkText}>收起</Text>
      </Pressable>
    </View>
  );
  const bodyStep = () => {
    if (stepId === 'mood') {
      return (
        <>
          <Text style={styles.question}>{shortName}今天精神怎么样？</Text>
          <View style={styles.options}>
            {config.spirit_options.map(option => (
              <OptionRow key={option} label={SPIRIT_LABELS[option] ?? option} hint={SPIRIT_HINTS[option] ?? ''}
                selected={form.spirit === option} onPress={() => setForm(prev => ({ ...prev, spirit: option }))} />
            ))}
          </View>
          <Text style={[styles.question, styles.questionFollow]}>{shortName}吃得怎么样？</Text>
          <View style={styles.options}>
            {config.appetite_options.map(option => (
              <OptionRow key={option} label={APPETITE_LABELS[option] ?? option} hint={APPETITE_HINTS[option] ?? ''}
                selected={form.appetite === option} onPress={() => setForm(prev => ({ ...prev, appetite: option }))} />
            ))}
          </View>
        </>
      );
    }
    if (stepId === 'body') {
      return (
        <>
          <Text style={styles.question}>最近两天有这些情况吗？</Text>
          <Text style={styles.subHint}>有就勾上，勾几项下一步就问几项。</Text>
          <View style={styles.checkGrid}>
            {config.symptoms.map(item => {
              const on = Boolean(form.symptoms[item.code]);
              return (
                <Pressable key={item.code} accessibilityRole="checkbox" accessibilityLabel={item.label}
                  accessibilityState={{ checked: on }} onPress={() => toggleSymptom(item.code)}
                  style={({ pressed }) => [styles.checkRow, on && styles.checkRowOn, pressed && styles.pressed]}>
                  <View style={[styles.box, on && styles.boxOn]}>{on ? <Icon name="check" size={12} color={colors.onBrand} /> : null}</View>
                  <Text style={[styles.checkLabel, on && { color: colors.accent, fontWeight: '500' }]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {selectedCodes.length > 0 ? (
            <View style={styles.tally}>
              <Text style={styles.tallyText}>已勾选 {selectedCodes.length} 项</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="清空已勾选症状" onPress={() => setForm(prev => ({ ...prev, symptoms: {} }))} hitSlop={8}>
                <Text style={styles.linkText}>清空</Text>
              </Pressable>
            </View>
          ) : null}
        </>
      );
    }
    if (stepId === 'detail' && spec && answer) {
      const band = (part: 'duration' | 'frequency', bands: string[], labels: Record<string, string>, value: string | null, title: string) => (
        <>
          <Text style={styles.question}>{title}</Text>
          <View style={styles.pickerRow}>
            <Pressable accessibilityRole="button" accessibilityLabel={title}
              onPress={() => setPicking(picking?.part === part ? null : { code: spec.code, part })}
              style={({ pressed }) => [styles.answerBox, !value && styles.answerBoxEmpty, pressed && styles.pressed]}>
              <Text style={value ? styles.answerValue : styles.answerPlaceholder}>{value ? labels[value] ?? value : '选择'}</Text>
              <Icon name={value ? 'check' : 'plus'} size={18} color={value ? colors.accent : colors.secondary} />
            </Pressable>
          </View>
          {picking?.code === spec.code && picking.part === part ? showBandPicker(part, bands, labels, value) : null}
        </>
      );
      return (
        <>
          <View style={styles.symptomHead}>
            <Text style={styles.question}>{spec.label}</Text>
            <Text style={styles.stepTally}>{index + 1} / {selectedCodes.length}</Text>
          </View>
          {band('duration', config.duration_bands, DURATION_LABELS, answer.duration, '持续多久了？')}
          {spec.frequency ? band('frequency', config.frequency_bands, FREQUENCY_LABELS, answer.frequency, '大概几次？') : null}
          {spec.severe_label ? (
            <Pressable accessibilityRole="switch" accessibilityLabel={spec.severe_label}
              accessibilityState={{ checked: answer.severe }} onPress={() => patchSymptom(spec.code, { severe: !answer.severe })}
              style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}>
              <Text style={styles.switchLabel}>{spec.severe_label}</Text>
              <Switch value={answer.severe} onValueChange={value => patchSymptom(spec.code, { severe: value })}
                accessible={false} trackColor={{ false: colors.border, true: colors.brand }} thumbColor={colors.background} />
            </Pressable>
          ) : null}
          <TextInput style={styles.notes} value={answer.notes} maxLength={config.notes_max} multiline
            accessibilityLabel={`${spec.label}的补充说明`}
            placeholder={`想补充点什么？可不填，${config.notes_max} 字以内`} placeholderTextColor={colors.disabledText}
            selectionColor={colors.brand}
            onChangeText={text => patchSymptom(spec.code, { notes: text })} />
        </>
      );
    }
    if (stepId === 'signs') {
      return (
        <>
          <Text style={styles.question}>{shortName}有这些情况吗？</Text>
          <View style={styles.dangerNote}>
            <Icon name="alert" size={16} color={colors.danger} />
            <Text style={styles.dangerNoteText}>出现以下任一情况，不必等初筛结果，请立即联系兽医或就近就医。</Text>
          </View>
          {config.redlines.map(item => (
            <View key={item.code} style={styles.redline}>
              <Text style={styles.redlineTitle}>{item.label}</Text>
              {item.options ? (
                <View style={styles.chips}>
                  {item.options.map(option => (
                    <ChoiceChip key={option.code} role="checkbox" danger label={option.label}
                      selected={form.redlineOptions.includes(option.code)} onPress={() => toggleRedline(option.code)} />
                  ))}
                </View>
              ) : (
                <Text style={styles.cardHint}>呕吐持续超过 24 小时会自动判定，无需勾选。</Text>
              )}
            </View>
          ))}
          {redlineHit ? (
            <View style={styles.dangerNote}>
              <Icon name="alert" size={16} color={colors.danger} />
              <Text style={styles.dangerNoteText}>已勾选：提交后直接给出立即就医的流程与准备清单。</Text>
            </View>
          ) : (
            <Text style={styles.cardHint}>都没有就不用勾，直接继续。</Text>
          )}
        </>
      );
    }
    return (
      <>
        <Text style={styles.question}>要给兽医留点证据吗？</Text>
        <Text style={styles.subHint}>{'照片最多 3 张，单张 ≤10 MiB。\n视频最多 1 段，≤30 秒、≤50 MiB。'}</Text>
        <View style={styles.row}>
          <Button title={photosFull ? `照片已满（${MAX_PHOTOS}）` : photoCount ? `照片（${photoCount}/${MAX_PHOTOS}）` : '添加照片'}
            variant="secondary" disabled={photosFull || busy} onPress={() => void pickMedia('photo')} style={styles.half} />
          <Button title={videosFull ? '视频已满' : '添加视频'}
            variant="secondary" disabled={videosFull || busy} onPress={() => void pickMedia('video')} style={styles.half} />
        </View>
        {pending.map(item => (
          <View key={item.key} style={styles.mediaRow}>
            <Icon name="file" size={18} color={colors.secondary} />
            <Text style={styles.mediaText}>{item.kind === 'photo' ? '照片' : '视频'} · {(item.file.size / (1024 * 1024)).toFixed(1)} MiB</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`移除该${item.kind === 'photo' ? '照片' : '视频'}`}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              onPress={() => setPending(prev => prev.filter(entry => entry.key !== item.key))}>
              <Text style={styles.linkText}>移除</Text>
            </Pressable>
          </View>
        ))}
        <Text style={styles.summaryTitle}>这次记录</Text>
        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>精神 · 食欲</Text>
            <Text style={styles.summaryValue}>
              {[form.spirit ? SPIRIT_LABELS[form.spirit] : '', form.appetite ? APPETITE_LABELS[form.appetite] : ''].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>身体症状</Text>
            <Text style={styles.summaryValue}>{selectedCodes.length > 0 ? selectedCodes.map(code => config.symptoms.find(item => item.code === code)?.label ?? code).join('、') : '未勾选'}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>紧急信号</Text>
            <Text style={styles.summaryValue}>{redlineHit ? `已勾选 ${form.redlineOptions.length} 项` : '未勾选'}</Text>
          </View>
        </View>
        <Text style={styles.footNote}>{DISCLAIMER_TEXT}</Text>
      </>
    );
  };

  return (
    <Screen key={stepId + index} adjustForKeyboard footer={
      <>
        {problemBlock}
        <View style={styles.footerRow}>
          <Button title="上一步" variant="secondary" onPress={prevStep} style={styles.half} />
          <Button title={stepId === 'proof' ? '提交初筛' : '下一步'} busy={busy}
            disabled={stepId === 'mood' && !bodyDone} onPress={next} style={styles.half} />
        </View>
        <Text style={styles.footerNote}>
          {stepId === 'mood' && !bodyDone ? '这两项选完就能继续'
            : stepId === 'signs' ? '都没有就直接继续'
            : stepId === 'proof' ? '提交前还能回头再看一遍'
            : '答案随时可以回头改'}
        </Text>
      </>
    }>
      <PageHeader title={STEP_TITLES[stepId]} onBack={prevStep} />
      <View style={styles.progressHead}>
        <Text style={styles.progressText}>第 {pageNo} / {totalPages} 步</Text>
        <Text style={styles.progressMeta}>{stepMeta}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.trackFill, { width: `${progress}%` }]} />
      </View>
      {bodyStep()}
    </Screen>
  );
}

const SPIRIT_HINTS: Record<string, string> = { normal: '会自己活动，对声音有反应', slightly_down: '比平时安静，还愿意动', markedly_down: '躲着不动，叫它也没什么反应' };
const APPETITE_HINTS: Record<string, string> = { normal: '吃得跟平时差不多', decreased: '吃了一点就不吃了', refused: '完全没吃' };

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },

  subjectCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.s3, backgroundColor: colors.surfaceRaised, borderRadius: radius.lg, padding: spacing.s3, minHeight: 88 },
  subjectAvatar: { width: 64, height: 64, borderRadius: 32 },
  subjectTexts: { flex: 1, gap: 2 },
  subjectLabel: { ...typography.label, color: colors.secondary },
  subjectName: { ...typography.emphasis, color: colors.text },
  subjectTag: { minHeight: 26, borderRadius: 13, backgroundColor: colors.brandSoft, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  subjectTagText: { ...typography.label, color: colors.accent },

  emergency: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.s2, backgroundColor: colors.dangerBg, borderRadius: radius.md, paddingVertical: spacing.s3, paddingHorizontal: spacing.s4 },
  emergencyText: { ...typography.caption, color: colors.danger, flex: 1 },
  introTitle: { ...typography.sectionTitle, color: colors.text, marginTop: spacing.s1 },
  introBody: { ...typography.body, color: colors.secondary },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s2, paddingHorizontal: spacing.s1 },
  noteText: { ...typography.caption, color: colors.secondary, flex: 1 },
  introDisclaimer: { ...typography.label, color: colors.secondary, textAlign: 'center' },

  card: { padding: spacing.s4, borderRadius: radius.lg, backgroundColor: colors.surfaceRaised, gap: spacing.s3 },
  loadingCard: { alignItems: 'center', paddingVertical: spacing.s7 },
  cardHint: { ...typography.caption, color: colors.secondary },

  // 进度条只用一格橘色长度表达位置，不做装饰性渐变或阴影。
  progressHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: spacing.s1 },
  progressText: { ...typography.caption, fontWeight: '600', color: colors.text },
  progressMeta: { ...typography.label, color: colors.secondary },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.disabledBg, overflow: 'hidden' },
  trackFill: { height: 4, borderRadius: 2, backgroundColor: colors.brand },

  question: { ...typography.sectionTitle, color: colors.text, marginTop: spacing.s4 },
  questionFollow: { marginTop: spacing.s5 },
  subHint: { ...typography.caption, color: colors.secondary, marginTop: -spacing.s1 },

  options: { gap: spacing.s2, marginTop: spacing.s2 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s3, minHeight: 64, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, paddingVertical: spacing.s3, paddingHorizontal: spacing.s4 },
  optionRowOn: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  optionTexts: { flex: 1, gap: 2 },
  optionLabel: { ...typography.body, fontWeight: '500', color: colors.text },
  optionHint: { ...typography.caption, color: colors.secondary },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: colors.brand, borderColor: colors.brand },

  checkGrid: { gap: spacing.s2, marginTop: spacing.s3 },
  checkRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.s3, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, paddingVertical: spacing.s2, paddingHorizontal: spacing.s4 },
  checkRowOn: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  box: { width: 18, height: 18, borderRadius: 5, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  checkLabel: { ...typography.caption, color: colors.text, flex: 1 },
  tally: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.s2, marginTop: spacing.s1 },
  tallyText: { ...typography.label, color: colors.secondary },

  symptomHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.s2 },
  stepTally: { ...typography.label, color: colors.secondary },
  pickerRow: { marginTop: spacing.s2 },
  answerBox: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.s2, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand, backgroundColor: colors.brandSoft, paddingHorizontal: spacing.s4 },
  answerBoxEmpty: { borderColor: colors.border, backgroundColor: colors.background },
  answerValue: { ...typography.body, fontWeight: '600', color: colors.accent },
  answerPlaceholder: { ...typography.body, color: colors.secondary },
  pickerCard: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s2, marginTop: spacing.s2, padding: spacing.s3, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  pickerCancel: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.s1 },
  linkText: { ...typography.caption, color: colors.accent },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s2 },
  chip: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-start', paddingHorizontal: spacing.s3, paddingVertical: spacing.s2, borderRadius: radius.md, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
  chipDanger: { borderColor: colors.danger },
  chipDangerOn: { backgroundColor: colors.dangerBg, borderColor: colors.danger },
  chipText: { ...typography.caption, color: colors.text },
  chipHint: { ...typography.label, color: colors.secondary },

  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.s3, backgroundColor: colors.warningBg, borderRadius: radius.md, paddingVertical: spacing.s2, paddingHorizontal: spacing.s3, marginTop: spacing.s4 },
  switchLabel: { ...typography.caption, color: colors.warning, flex: 1 },
  notes: { minHeight: 72, marginTop: spacing.s2, borderRadius: 16, backgroundColor: colors.surfaceRaised, paddingVertical: spacing.s3, paddingHorizontal: spacing.s5, ...typography.caption, color: colors.text, textAlignVertical: 'top' },

  dangerNote: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.s2, backgroundColor: colors.dangerBg, borderRadius: radius.md, padding: spacing.s3, marginTop: spacing.s2 },
  dangerNoteText: { ...typography.caption, color: colors.danger, flex: 1 },
  redline: { gap: spacing.s2, marginTop: spacing.s3 },
  redlineTitle: { ...typography.caption, fontWeight: '600', color: colors.text },

  row: { flexDirection: 'row', gap: spacing.s2, marginTop: spacing.s2 },
  half: { flex: 1 },
  mediaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s2, backgroundColor: colors.surfaceRaised, borderRadius: radius.md, paddingVertical: spacing.s2, paddingHorizontal: spacing.s3 },
  mediaText: { ...typography.caption, color: colors.text, flex: 1 },

  summaryTitle: { ...typography.label, fontWeight: '500', color: colors.secondary, marginTop: spacing.s4 },
  summaryCard: { gap: spacing.s2, borderRadius: radius.lg, backgroundColor: colors.surfaceRaised, padding: spacing.s4 },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.s3 },
  summaryKey: { width: 76, ...typography.caption, color: colors.secondary },
  summaryValue: { flex: 1, ...typography.caption, color: colors.text },

  footerRow: { flexDirection: 'row', gap: spacing.s2 },
  footerNote: { ...typography.label, color: colors.secondary, textAlign: 'center' },
  problemBlock: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.s2, backgroundColor: colors.warningBg, borderRadius: radius.md, padding: spacing.s3 },
  problemText: { ...typography.caption, color: colors.warning, flex: 1 },
  footNote: { ...typography.label, color: colors.secondary, textAlign: 'center', marginTop: spacing.s2 },
});
