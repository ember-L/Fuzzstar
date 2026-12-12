import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from './theme';

// 小节标题：sectionTitle 20/28 ＋右侧 12 操作（如「查看全部 ›」），操作触达≥44。
export function SectionHeader({ title, actionLabel, onAction, style }: {
  title: string; actionLabel?: string; onAction?: () => void; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.row, style]}>
      <Text style={styles.title}>{title}</Text>
      {actionLabel ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8} style={styles.actionTouch}>
          <Text style={styles.action}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '600', color: colors.text },
  actionTouch: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  action: { fontSize: 12, lineHeight: 18, color: colors.secondary },
});
