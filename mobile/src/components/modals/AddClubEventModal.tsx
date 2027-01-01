import { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
} from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';
import { invalidateEventData } from '@/lib/queryKeys';
import { addEventDuration, DEFAULT_EVENT_DURATION_MINUTES } from '@shared/event-duration';

interface AddClubEventModalProps {
  visible: boolean;
  clubId?: string;
  onClose: () => void;
}

const EVENT_TYPES = [
  { value: 'training', label: 'Training' },
  { value: 'social', label: 'Social Event' },
  { value: 'match', label: 'Match' },
  { value: 'tournament', label: 'Tournament' },
];

export function AddClubEventModal({ visible, clubId, onClose }: AddClubEventModalProps) {
  const [eventType, setEventType] = useState('training');
  const [name, setName] = useState('');
  const [opponent, setOpponent] = useState('');
  const [location, setLocation] = useState('');
  const [startTime, setStartTime] = useState(new Date());

  const resetForm = () => {
    setEventType('training');
    setName('');
    setOpponent('');
    setLocation('');
    setStartTime(new Date());
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!clubId) throw new Error('Select a club before adding a club-wide event');
      if (!location.trim()) throw new Error('Location is required');
      const endTime = addEventDuration(startTime, DEFAULT_EVENT_DURATION_MINUTES);
      return apiRequest(`/api/clubs/${clubId}/events`, {
        method: 'POST',
        body: JSON.stringify({
          type: eventType,
          name: name.trim() || undefined,
          opponent: opponent.trim() || undefined,
          location: location.trim(),
          startTime: startTime.toISOString(),
          endTime: endTime.toISOString(),
        }),
      });
    },
    onSuccess: () => {
      invalidateEventData();
      Alert.alert('Success', 'Club-wide event added to the club calendar');
      resetForm();
      onClose();
    },
    onError: (error: Error) => Alert.alert('Could not create club-wide event', error.message),
  });

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>Add club-wide event</Text>
        <View style={styles.typeRow}>
          {EVENT_TYPES.map((type) => (
            <TouchableOpacity
              key={type.value}
              style={[styles.typeChip, eventType === type.value && styles.typeChipActive]}
              onPress={() => setEventType(type.value)}
            >
              <Text style={[styles.typeChipText, eventType === type.value && styles.typeChipTextActive]}>
                {type.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <TextInput style={styles.input} placeholder="Event name" value={name} onChangeText={setName} />
        {eventType === 'match' && (
          <TextInput style={styles.input} placeholder="Opponent" value={opponent} onChangeText={setOpponent} />
        )}
        <TextInput style={styles.input} placeholder="Location" value={location} onChangeText={setLocation} />
        <Text style={styles.helpText}>Starts now by default and lasts 2 hours. Use the website to pick another time.</Text>
        <View style={styles.actions}>
          <TouchableOpacity style={styles.secondaryButton} onPress={onClose}>
            <Text>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={() => createMutation.mutate()}
            disabled={createMutation.isPending}
          >
            <Text style={styles.primaryButtonText}>
              {createMutation.isPending ? 'Saving...' : 'Add to club calendar'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    paddingTop: 56,
    gap: 12,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
  },
  typeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  typeChip: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  typeChipActive: {
    backgroundColor: '#111827',
    borderColor: '#111827',
  },
  typeChipText: {
    color: '#111827',
  },
  typeChipTextActive: {
    color: '#FFFFFF',
  },
  input: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  helpText: {
    color: '#6B7280',
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 12,
  },
  secondaryButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  primaryButton: {
    backgroundColor: '#111827',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
});
