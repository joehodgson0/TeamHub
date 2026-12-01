import { Alert, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/config';
import { apiRequest, queryClient } from '@/lib/queryClient';

type TrialistRequest = { id: string; email: string; createdAt: string };

export default function TrialistRequestsPanel({ teamId }: { teamId: string }) {
  const queryKey = ['/api/teams', teamId, 'trialist-invitations'];
  const { data, isLoading, isError, error } = useQuery<{ requests: TrialistRequest[] }>({
    queryKey,
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/teams/${teamId}/trialist-invitations`, { credentials: 'include' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load requests');
      return result;
    },
    staleTime: 30_000,
  });

  const review = useMutation({
    mutationFn: async ({ requestId, decision }: { requestId: string; decision: 'approve' | 'reject' }) =>
      apiRequest(`/api/trialist-invitations/${requestId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }),
    onSuccess: async (_result, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ['/api/trialist-invitations/mine'] }),
      ]);
      Alert.alert(
        variables.decision === 'approve' ? 'Trial approved' : 'Request declined',
        variables.decision === 'approve' ? 'An invitation has been emailed to the family.' : 'No invitation was sent.',
      );
    },
    onError: (error: Error) => {
      Alert.alert('Could not review request', error.message);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Trialist requests</Text>
      {isLoading ? <Text style={styles.help}>Loading requests...</Text> : null}
      {isError ? <Text style={styles.error}>{error instanceof Error ? error.message : 'Could not load trialist requests.'}</Text> : null}
      {!isLoading && !isError && !data?.requests.length ? <Text style={styles.help}>No pending requests.</Text> : null}
      {data?.requests.map((request) => (
        <View key={request.id} style={styles.request}>
          <Text style={styles.email}>{request.email}</Text>
          <Text style={styles.help}>Requested {new Date(request.createdAt).toLocaleDateString()}</Text>
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.approveButton, review.isPending && styles.disabled]}
              disabled={review.isPending}
              onPress={() => review.mutate({ requestId: request.id, decision: 'approve' })}
            >
              <Text style={styles.approveText}>Approve and invite</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.rejectButton, review.isPending && styles.disabled]}
              disabled={review.isPending}
              onPress={() => review.mutate({ requestId: request.id, decision: 'reject' })}
            >
              <Text style={styles.rejectText}>Reject</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 12, gap: 10, marginTop: 12 },
  title: { fontSize: 14, fontWeight: '700', color: '#111827' },
  help: { fontSize: 12, color: '#6b7280' },
  error: { fontSize: 12, color: '#b91c1c' },
  request: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 10, gap: 8 },
  email: { fontSize: 14, fontWeight: '600', color: '#111827' },
  actions: { flexDirection: 'row', gap: 8 },
  approveButton: { backgroundColor: '#047857', borderRadius: 6, paddingVertical: 9, paddingHorizontal: 10, alignItems: 'center', flex: 1 },
  approveText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  rejectButton: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, paddingVertical: 9, paddingHorizontal: 12, alignItems: 'center' },
  rejectText: { color: '#374151', fontSize: 12, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
