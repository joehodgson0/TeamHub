import { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { Stack, useLocalSearchParams, router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useUser } from '@/context/UserContext';
import { API_BASE_URL } from '@/lib/config';
import { invalidateEventData } from '@/lib/queryKeys';
import { queryClient } from '@/lib/queryClient';
import { getEventParticipationPhase } from '@shared/event-participation';
import { availabilityLabel } from '@/components/ParentAvailabilityControls';

type RosterPlayer = { id: string; name: string };

export default function AttendanceScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { user } = useUser();

  const { data: eventResponse, isLoading: eventLoading } = useQuery({
    queryKey: ['/api/events', eventId],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/events/${eventId}`, { credentials: 'include' });
      return response.json();
    },
    enabled: !!eventId,
  });

  const { data: rosterResponse, isLoading: rosterLoading } = useQuery<{ success: boolean; players: RosterPlayer[] }>({
    queryKey: ['/api/events', eventId, 'roster'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/events/${eventId}/roster`, { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to load the event player list');
      return response.json();
    },
    enabled: !!eventId,
  });

  const event = eventResponse?.event;
  const assigned = Boolean(user?.roles?.includes('coach') && event?.teamId && user.teamIds?.includes(event.teamId));
  const phase = event ? getEventParticipationPhase(event.startTime, event.endTime) : 'upcoming';
  const players = rosterResponse?.players || [];

  const mutation = useMutation({
    mutationFn: async ({ playerId, attendance }: { playerId: string; attendance: 'attended' | 'absent' }) => {
      const response = await fetch(`${API_BASE_URL}/api/events/${eventId}/attendance`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'com.myapp.mobile',
        },
        credentials: 'include',
        body: JSON.stringify({ playerId, attendance }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Update failed');
    },
    onSuccess: async () => {
      await invalidateEventData();
      await queryClient.invalidateQueries({ queryKey: ['/api/events', eventId] });
    },
    onError: (error: Error) => Alert.alert('Could not save attendance', error.message),
  });

  const title = useMemo(() => {
    if (!event) return 'Attendance';
    if (event.type === 'match') return `Attendance · vs ${event.opponent || 'Opponent'}`;
    return `Attendance · ${event.name || event.type}`;
  }, [event]);

  if (eventLoading || rosterLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color="#2563EB" />
      </View>
    );
  }

  if (!event) {
    return (
      <View style={styles.centered}>
        <Text style={styles.empty}>This event could not be loaded.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      <Stack.Screen options={{ title }} />
      <View style={styles.content}>
        <Text style={styles.heading}>{title}</Text>
        <Text style={styles.meta}>{new Date(event.startTime).toLocaleString('en-GB')}</Text>
        {!assigned && (
          <Text style={styles.warning}>Only coaches assigned to this team can record attendance.</Text>
        )}
        {phase !== 'completed' && (
          <Text style={styles.warning}>Attendance can be recorded after the event ends.</Text>
        )}
        {players.map((player) => {
          const attendance = event.attendance?.[player.id];
          const availability = event.availability?.[player.id];
          return (
            <View key={player.id} style={styles.row}>
              <View style={styles.rowInfo}>
                <Text style={styles.name}>{player.name}</Text>
                <Text style={styles.availability}>Availability: {availabilityLabel(availability)}</Text>
                <Text style={styles.attendanceState}>
                  {attendance === 'attended' ? 'Attended' : attendance === 'absent' ? 'Absent' : 'Not recorded'}
                </Text>
              </View>
              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.action, attendance === 'attended' && styles.attended]}
                  disabled={!assigned || phase !== 'completed' || mutation.isPending}
                  onPress={() => mutation.mutate({ playerId: player.id, attendance: 'attended' })}
                  testID={`button-attended-${player.id}`}
                >
                  <Text style={[styles.actionText, attendance === 'attended' && styles.actionTextActive]}>Attended</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.action, attendance === 'absent' && styles.absent]}
                  disabled={!assigned || phase !== 'completed' || mutation.isPending}
                  onPress={() => mutation.mutate({ playerId: player.id, attendance: 'absent' })}
                  testID={`button-absent-${player.id}`}
                >
                  <Text style={[styles.actionText, attendance === 'absent' && styles.actionTextActive]}>Absent</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
        <TouchableOpacity style={styles.back} onPress={() => router.back()}>
          <Text style={styles.backText}>Back to events</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  heading: { fontSize: 22, fontWeight: '700', color: '#111827' },
  meta: { fontSize: 14, color: '#6B7280', marginBottom: 8 },
  warning: { color: '#92400E', backgroundColor: '#FFFBEB', padding: 10, borderRadius: 8 },
  empty: { color: '#6B7280' },
  row: {
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    backgroundColor: '#F9FAFB',
    gap: 10,
  },
  rowInfo: { gap: 2 },
  name: { fontSize: 16, fontWeight: '700', color: '#111827' },
  availability: { fontSize: 13, color: '#4B5563' },
  attendanceState: { fontSize: 13, fontWeight: '600', color: '#1F2937' },
  actions: { flexDirection: 'row', gap: 8 },
  action: {
    flex: 1,
    minHeight: 42,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  attended: { backgroundColor: '#10B981', borderColor: '#10B981' },
  absent: { backgroundColor: '#EF4444', borderColor: '#EF4444' },
  actionText: { fontWeight: '700', color: '#374151' },
  actionTextActive: { color: '#fff' },
  back: { marginTop: 8, alignItems: 'center' },
  backText: { color: '#007AFF', fontWeight: '600' },
});
