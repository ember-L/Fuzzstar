import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

// 详情页统一返回头（沿用健康初筛画板）：38×38 圆形返回键 + 20/28 标题。
export function PageHeader({ title, onBack }: { title: string; onBack?: () => void }) {
  const router = useRouter();
  // onBack：分步流程里返回键应退回上一步，而不是直接退出整页。
  const back = () => {
    if (onBack) { onBack(); return; }
    if (router.canGoBack()) router.back(); else router.replace('/profile');
  };
  return (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="返回" hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} onPress={back} style={styles.back}>
        <Text style={styles.backText}>‹</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <View style={styles.spacer} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 24, lineHeight: 32, color: colors.text, marginTop: -2 },
  spacer: { width: 38 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '600', color: colors.text },
});
