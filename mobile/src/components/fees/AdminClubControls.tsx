import { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/config';
import { apiRequest } from '@/lib/queryClient';

export default function AdminClubControls() {
  const queryClient = useQueryClient();
  const [commissionInputs, setCommissionInputs] = useState<Record<string, string>>({});
  const applicationsQuery = useQuery({
    queryKey: ['/api/admin/club-manager/applications'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/admin/club-manager/applications`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load applications');
      return response.json();
    },
  });
  const clubsQuery = useQuery({
    queryKey: ['/api/clubs'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/clubs`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load clubs');
      return response.json();
    },
  });
  const review = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) => apiRequest(`/api/admin/club-manager/applications/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['/api/admin/club-manager/applications'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/clubs'] });
    },
  });
  const saveCommission = useMutation({
    mutationFn: ({ id, platformFeeBps }: { id: string; platformFeeBps: number }) => apiRequest(`/api/clubs/${id}/platform-commission`, {
      method: 'PATCH',
      body: JSON.stringify({ platformFeeBps }),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['/api/clubs'] }),
  });
  const applications = applicationsQuery.data?.applications || [];
  const clubs = clubsQuery.data?.clubs || clubsQuery.data || [];

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Administrator club controls</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>ClubManager applications</Text>
        {applicationsQuery.isLoading ? <Text style={styles.muted}>Loading applications…</Text> : applicationsQuery.isError ? <Text style={styles.error}>{applicationsQuery.error.message}</Text> : applications.length === 0 ? <Text style={styles.muted}>No pending applications.</Text> : applications.map((application: any) => (
          <View key={application.id} style={styles.application}>
            <Text style={styles.person}>{application.applicantName}</Text>
            <Text style={styles.muted}>{application.email}</Text>
            <Text style={styles.muted}>{application.requestNewClub ? 'New club' : 'Existing club'}: {application.requestedClubName}</Text>
            <View style={styles.actions}>
              <TouchableOpacity style={styles.reject} disabled={review.isPending} onPress={() => review.mutate({ id: application.id, decision: 'reject' })}><Text style={styles.rejectText}>Reject</Text></TouchableOpacity>
              <TouchableOpacity style={styles.approve} disabled={review.isPending} onPress={() => review.mutate({ id: application.id, decision: 'approve' })}><Text style={styles.approveText}>Approve</Text></TouchableOpacity>
            </View>
          </View>
        ))}
        {review.isError ? <Text style={styles.error}>{review.error.message}</Text> : null}
      </View>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Club commission</Text>
        <Text style={styles.muted}>Commission is deducted from the club’s Stripe payment. TeamHub absorbs Stripe processing fees. Enter 0 to 100%; 0% disables the commission.</Text>
        {clubsQuery.isLoading ? <Text style={styles.muted}>Loading clubs…</Text> : clubsQuery.isError ? <Text style={styles.error}>{clubsQuery.error.message}</Text> : (Array.isArray(clubs) ? clubs : []).map((club: any) => {
          const value = commissionInputs[String(club.id)] ?? ((Number(club.platformFeeBps || 0) / 100).toFixed(2));
          return <View key={club.id} style={styles.application}>
            <Text style={styles.person}>{club.name}</Text>
            <View style={styles.commissionRow}>
              <TextInput style={styles.input} value={value} onChangeText={(text) => setCommissionInputs((current) => ({ ...current, [String(club.id)]: text }))} keyboardType="decimal-pad" />
              <Text style={styles.percent}>%</Text>
              <TouchableOpacity style={styles.approve} disabled={saveCommission.isPending || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100} onPress={() => saveCommission.mutate({ id: String(club.id), platformFeeBps: Math.round(Number(value) * 100) })}><Text style={styles.approveText}>Save</Text></TouchableOpacity>
            </View>
          </View>;
        })}
        {saveCommission.isError ? <Text style={styles.error}>{saveCommission.error.message}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12, marginBottom: 24 },
  sectionTitle: { color: '#17251F', fontSize: 18, fontWeight: '700' },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E7E2', borderRadius: 14, padding: 14, gap: 8 },
  cardTitle: { color: '#17251F', fontSize: 15, fontWeight: '700' },
  application: { borderTopWidth: 1, borderColor: '#EDF0EC', paddingTop: 10, marginTop: 4, gap: 5 },
  person: { color: '#17251F', fontSize: 14, fontWeight: '700' },
  muted: { color: '#68756E', fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 5 },
  reject: { borderWidth: 1, borderColor: '#E5B7B3', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  rejectText: { color: '#9A3029', fontWeight: '700', fontSize: 12 },
  approve: { backgroundColor: '#315C48', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center' },
  approveText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  commissionRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  input: { flex: 1, borderWidth: 1, borderColor: '#D8DFD9', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: '#17251F' },
  percent: { color: '#526158', fontWeight: '600' },
  error: { color: '#B42318', fontSize: 12 },
});
