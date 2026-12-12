import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../shared/ui/Screen';
import { PageHeader } from '../../shared/ui/PageHeader';
import { colors } from '../../shared/ui/theme';

const FAQ: [string, string][] = [
  ['健康初筛能代替兽医吗？', '初筛与 AI 建议仅作日常养护参考，不能替代兽医检查、诊断或治疗。猫咪出现呼吸困难、持续抽搐等紧急症状时，请立即联系兽医，不要等待 App 回复。'],
  ['为什么生成等功能有次数限制？', '内测期间生成等功能有当日用量限制，以 App 提示为准，可能因服务维护或第三方模型状态而暂不可用。'],
  ['如何管理或注销账号？', '在「我的 → 账号与数据 → 隐私与数据」中管理通知与训练授权，或申请注销账号。'],
];

export default function HelpScreen() {
  return (
    <Screen>
      <PageHeader title="帮助与反馈" />
      <View style={styles.card}>
        <Text style={styles.cardTitle}>联系支持</Text>
        <Text style={styles.body}>帮助文档与支持渠道即将上线；当前问题可通过注册邮箱联系项目组。</Text>
      </View>
      <Text style={styles.groupLabel}>常见问题</Text>
      {FAQ.map(([q, a]) => (
        <View key={q} style={styles.card}>
          <Text style={styles.cardTitle}>{q}</Text>
          <Text style={styles.body}>{a}</Text>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 20, backgroundColor: colors.surfaceRaised, gap: 8 },
  cardTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text },
  body: { fontSize: 14, lineHeight: 21, color: colors.secondary },
  groupLabel: { fontSize: 12, fontWeight: '500', color: colors.secondary, marginTop: 8 },
});
