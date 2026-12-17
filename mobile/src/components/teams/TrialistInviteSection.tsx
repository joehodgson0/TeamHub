import { useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View, StyleSheet } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/config';
import { apiRequest, queryClient } from '@/lib/queryClient';

type TrialistStatus = 'pending_review' | 'invited' | 'rejected' | 'accepted' | 'expired';
type TrialistDashboard = {
  teams: { id: string; name: string; ageGroup: string }[];
  requests: {
    id: string;
    teamId: string;
    teamName: string;
    ageGroup: string;
    email: string;
    status: TrialistStatus;
    createdAt: string;
  }[];
};

const statusLabels: Record<TrialistStatus, string> = {
  pending_review: 'Waiting for coach approval',
  invited: 'Invitation sent',
  rejected: 'Not approved',
  accepted: 'Accepted',
  expired: 'Invitation expired',
};

export default function TrialistInviteSection() {
  const [email, setEmail] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const { data, isLoading, isError, error } = useQuery<TrialistDashboard>({
    queryKey: ['/api/trialist-invitations/mine'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/trialist-invitations/mine`, { credentials: 'include' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load trialist requests');
      return result;
    },
    staleTime: 30_000,
  });
  const activeTeamId = data?.teams.some((team) => team.id === selectedTeamId)
    ? selectedTeamId
    : data?.teams[0]?.id || '';

  const createRequest = useMutation({
    mutationFn: async () => {
      if (!activeTeamId) throw new Error('Choose a team first');
      return apiRequest(`/api/teams/${activeTeamId}/trialist-invitations`, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
    },
    onSuccess: async () => {
      setEmail('');
      await queryClient.invalidateQueries({ queryKey: ['/api/trialist-invitations/mine'] });
      Alert.alert('Request sent', 'A coach must approve the request before the other family is emailed.');
    },
    onError: (error: Error) => Alert.alert('Unable to request a trial', error.message),
  });

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Invite a family to trial</Text>
      <Text style={styles.help}>
        A coach approves the request before the family is emailed. They enter their child&apos;s details after accepting.
      </Text>
      {isLoading ? <Text style={styles.help}>Loading your teams...</Text> : null}
      {isError ? <Text style={styles.error}>{error instanceof Error ? error.message : 'Could not load your trialist requests.'}</Text> : null}
      {!isLoading && !data?.teams.length ? (
        <Text style={styles.help}>You can invite a family after one of your children is linked to a team.</Text>
      ) : null}
      {!!data?.teams.length && (
        <>
          {data.teams.length > 1 && (
            <View style={styles.teamChoices}>
              <Text style={styles.label}>Choose a team</Text>
              {data.teams.map((team) => (
                <TouchableOpacity
                  key={team.id}
                  style={[styles.teamChoice, activeTeamId === team.id && styles.selectedTeamChoice]}
                  onPress={() => setSelectedTeamId(team.id)}
                >
                  <Text style={[styles.teamChoiceText, activeTeamId === team.id && styles.selectedTeamChoiceText]}>
                    {team.name} · {team.ageGroup}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          <Text style={styles.label}>Another parent&apos;s email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="parent@example.com"
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <TouchableOpacity
            style={[styles.primaryButton, (!email.trim() || !activeTeamId || createRequest.isPending) && styles.disabled]}
            disabled={!email.trim() || !activeTeamId || createRequest.isPending}
            onPress={() => createRequest.mutate()}
          >
            <Text style={styles.primaryButtonText}>{createRequest.isPending ? 'Sending...' : 'Request trial'}</Text>
          </TouchableOpacity>
        </>
      )}
      {!!data?.requests.length && (
        <View style={styles.requests}>
          <Text style={styles.label}>Your requests</Text>
          {data.requests.map((request) => (
            <View key={request.id} style={styles.requestRow}>
              <View style={styles.requestText}>
                <Text style={styles.teamName}>{request.teamName} · {request.ageGroup}</Text>
                <Text style={styles.help}>{request.email}</Text>
              </View>
              <Text style={styles.status}>{statusLabels[request.status]}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 16, gap: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  title: { fontSize: 18, fontWeight: '700', color: '#111827' },
  help: { fontSize: 13, color: '#6b7280', lineHeight: 19 },
  error: { fontSize: 13, color: '#b91c1c' },
  label: { fontSize: 14, fontWeight: '600', color: '#374151' },
  teamChoices: { gap: 8 },
  teamChoice: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 10 },
  selectedTeamChoice: { backgroundColor: '#ecfdf5', borderColor: '#047857' },
  teamChoiceText: { color: '#374151', fontSize: 14 },
  selectedTeamChoiceText: { color: '#047857', fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 12, fontSize: 16, backgroundColor: '#fff' },
  primaryButton: { backgroundColor: '#047857', borderRadius: 8, padding: 13, alignItems: 'center' },
  primaryButtonText: { color: '#fff', fontWeight: '700' },
  disabled: { opacity: 0.5 },
  requests: { borderTopWidth: 1, borderTopColor: '#e5e7eb', paddingTop: 12, gap: 8 },
  requestRow: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 10, gap: 6 },
  requestText: { gap: 3 },
  teamName: { fontWeight: '600', color: '#111827' },
  status: { fontSize: 12, color: '#047857', fontWeight: '600' },
});
