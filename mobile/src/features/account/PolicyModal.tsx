import { Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { policyDocuments } from './policies';
import { colors, radius, spacing, typography } from '../../shared/ui/theme';
import { Button } from '../../shared/ui/Button';

export function PolicyModal({ pending, busy, error, onClose, onAgree }: {
  pending: boolean; busy: boolean; error?: string; onClose: () => void; onAgree?: () => void;
}) {
  const { height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const panelHeight = Math.max(0, Math.min(height * 0.78, height - top - bottom - 2 * spacing.s4));
  const close = () => { if (!busy) onClose(); };
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <SafeAreaView style={styles.backdrop}>
        <View accessibilityViewIsModal style={[styles.panel, { height: panelHeight }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>隐私政策与服务协议</Text>
            <Text style={styles.meta}>内测稿 · 正式发布前待审核</Text>
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.copy}>
            {Object.values(policyDocuments).map(({ title, version, sections }) => (
              <View key={version} style={styles.document}>
                <Text accessibilityRole="header" style={styles.documentTitle}>{title}（{version}）</Text>
                {sections.map(([heading, body]) => (
                  <View key={heading} style={styles.section}>
                    <Text accessibilityRole="header" style={styles.heading}>{heading}</Text>
                    <Text style={styles.body}>{body}</Text>
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>
          <View style={styles.footer}>
            {pending && !onAgree && !error ? <Text style={styles.body}>当前服务要求的协议版本不可在此确认。请检查 App 版本或联系内测管理员。</Text> : null}
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            {onAgree ? <Button title="我已阅读并同意两份文件" style={styles.button} busy={busy} onPress={onAgree} /> : null}
            <Button title={pending ? '稍后再读' : '关闭'} variant="secondary" style={styles.button} disabled={busy} onPress={close} />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#2D1B13A6', padding: spacing.s4 },
  panel: { width: '100%', maxWidth: 560, flexShrink: 1, backgroundColor: colors.background, borderRadius: radius.xl, overflow: 'hidden' },
  header: { padding: spacing.s4, gap: spacing.s1, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  title: { ...typography.sectionTitle, color: colors.text },
  meta: { ...typography.caption, color: colors.secondary },
  scroll: { flex: 1 },
  copy: { padding: spacing.s4, gap: spacing.s6 },
  document: { gap: spacing.s3 },
  documentTitle: { ...typography.emphasis, color: colors.accent },
  section: { gap: spacing.s1 },
  heading: { ...typography.body, fontWeight: '600', color: colors.text },
  body: { ...typography.caption, color: colors.secondary },
  footer: { padding: spacing.s4, gap: spacing.s2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  error: { ...typography.caption, color: colors.danger },
  button: { minHeight: 48, height: 'auto', paddingVertical: spacing.s3 },
});
