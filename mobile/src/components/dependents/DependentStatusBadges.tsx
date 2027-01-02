import { View, Text, StyleSheet } from 'react-native';
import { dependentStatusBadges, type DependentStatusInput } from '@shared/dependent-status';

const TONE: Record<string, { backgroundColor: string; color: string }> = {
  Trialist: { backgroundColor: '#DBEAFE', color: '#1D4ED8' },
  'Pending approval': { backgroundColor: '#FEF3C7', color: '#B45309' },
  'Registered / Active': { backgroundColor: '#DCFCE7', color: '#15803D' },
  'Expired trialist': { backgroundColor: '#FEE2E2', color: '#B91C1C' },
  'Consent incomplete': { backgroundColor: '#FFEDD5', color: '#C2410C' },
  'Medical incomplete': { backgroundColor: '#FCE7F3', color: '#BE185D' },
};

export function DependentStatusBadges(props: DependentStatusInput) {
  const badges = dependentStatusBadges(props);
  return (
    <View style={styles.row}>
      {badges.labels.map((label) => {
        const tone = TONE[label] || TONE.Trialist;
        return (
          <View key={label} style={[styles.badge, { backgroundColor: tone.backgroundColor }]}>
            <Text style={[styles.badgeText, { color: tone.color }]}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
