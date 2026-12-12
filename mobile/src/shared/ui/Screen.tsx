import { ReactNode } from 'react';
import { ScrollView, StyleSheet, type StyleProp, type ViewStyle, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from './theme';

// footer：长表单的主行动条。滚动区自己收窄，行动条始终可及，不用投影、只用一条 1px 边线分层。
export function Screen({ children, footer, contentStyle, adjustForKeyboard = false }: {
  children: ReactNode; footer?: ReactNode; contentStyle?: StyleProp<ViewStyle>; adjustForKeyboard?: boolean;
}) {
  return (
    <SafeAreaView edges={footer ? ['top', 'bottom'] : ['top']} style={styles.safe}>
      <ScrollView automaticallyAdjustKeyboardInsets={adjustForKeyboard} style={styles.scroll}
        keyboardShouldPersistTaps={adjustForKeyboard ? 'handled' : undefined}
        contentContainerStyle={[styles.content, contentStyle]}>{children}</ScrollView>
      {footer ? (
        <View style={styles.footer}>
          <View style={styles.footerInner}>{footer}</View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  // 画板基准 390 宽、左右边距 16；宽屏居中限宽保持可读
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: 16, paddingBottom: 32, gap: 12 },
  footer: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background, paddingHorizontal: 16, paddingVertical: 12 },
  footerInner: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 12 },
});
