import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';

type PlayerAvailability = {
  id: string;
  name: string;
  membershipStatus?: string;
};

export function availabilityLabel(status: string | undefined) {
  if (status === 'available') return 'Available';
  if (status === 'unavailable') return 'Unavailable';
  return 'Awaiting response';
}

export function ParentAvailabilityControls({
  eventId,
  players,
  availability,
  disabled,
  onChange,
}: {
  eventId: string;
  players: PlayerAvailability[];
  availability?: Record<string, string>;
  disabled?: boolean;
  onChange: (playerId: string, next: 'available' | 'unavailable') => void;
}) {
  if (players.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Your children</Text>
      {players.map((player) => {
        const status = availability?.[player.id] || 'pending';
        return (
          <View key={player.id} style={styles.card}>
            <View style={styles.info}>
              <Text style={styles.name}>{player.name}</Text>
              <Text
                style={[
                  styles.status,
                  status === 'available' && styles.statusAvailable,
                  status === 'unavailable' && styles.statusUnavailable,
                ]}
                testID={`availability-status-${eventId}-${player.id}`}
              >
                {availabilityLabel(status)}
              </Text>
            </View>
            <View style={styles.buttons}>
              <TouchableOpacity
                style={[styles.button, status === 'available' && styles.availableActive]}
                onPress={() => onChange(player.id, 'available')}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`Mark ${player.name} available`}
                testID={`button-available-${player.id}-${eventId}`}
              >
                <Text style={[styles.buttonText, status === 'available' && styles.buttonTextActive]}>Available</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, status === 'unavailable' && styles.unavailableActive]}
                onPress={() => onChange(player.id, 'unavailable')}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`Mark ${player.name} unavailable`}
                testID={`button-unavailable-${player.id}-${eventId}`}
              >
                <Text style={[styles.buttonText, status === 'unavailable' && styles.buttonTextActive]}>Unavailable</Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    gap: 8,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  card: {
    padding: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 10,
  },
  info: {
    gap: 2,
  },
  name: {
    fontSize: 15,
    color: '#111827',
    fontWeight: '600',
  },
  status: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600',
  },
  statusAvailable: {
    color: '#047857',
  },
  statusUnavailable: {
    color: '#B91C1C',
  },
  buttons: {
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#374151',
  },
  availableActive: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  unavailableActive: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  buttonTextActive: {
    color: '#FFFFFF',
  },
});
