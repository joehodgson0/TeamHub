import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { API_BASE_URL } from '@/lib/config';
import { useUser } from '@/context/UserContext';

export default function ClubManagerStatus() {
  const { user } = useUser();
  const query = useQuery({
    queryKey: ['/api/club-manager/applications/mine'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/club-manager/applications/mine`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load applications');
      return response.json();
    },
    retry: false,
  });
  const applications = query.data?.applications || [];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={async () => { await query.refetch(); }} />}>
      <Text style={styles.eyebrow}>Application tracking</Text>
      <Text style={styles.title}>Manager access status</Text>
      <Text style={styles.subtitle}>Your manager tools remain locked until an administrator approves an application.</Text>
      {!user && <Text style={styles.error}>Sign in with the account used to apply.</Text>}
      {query.isLoading ? <ActivityIndicator size="large" color="#315C48" /> : query.isError ? (
        <View style={styles.card}><Text style={styles.error}>We could not load your application status.</Text><TouchableOpacity onPress={() => query.refetch()}><Text style={styles.link}>Retry</Text></TouchableOpacity></View>
      ) : applications.length === 0 ? (
        <View style={styles.card}><Text style={styles.sectionTitle}>No application yet</Text><Text style={styles.subtitle}>Apply for access to a new or existing club.</Text><TouchableOpacity style={styles.action} onPress={() => router.push('/(auth)/club-manager-apply')}><Text style={styles.actionText}>Start an application</Text></TouchableOpacity></View>
      ) : applications.map((application: any) => (
        <View key={application.id} style={styles.card}>
          <Text style={styles.status}>{application.status === 'approved' ? 'Approved' : application.status === 'rejected' ? 'Rejected' : 'Pending review'}</Text>
          <Text style={styles.sectionTitle}>{application.requestedClubName || 'Club application'}</Text>
          <Text style={styles.subtitle}>{application.requestNewClub ? 'New club request' : 'Existing club request'} · Submitted {application.createdAt ? new Date(application.createdAt).toLocaleDateString() : 'recently'}</Text>
          {application.reviewNote ? <Text style={styles.note}>Administrator note: {application.reviewNote}</Text> : null}
          {application.status === 'approved' ? <Text style={styles.approved}>Your club manager access is active. Select that club from the Fees screen.</Text> : null}
          {application.status === 'rejected' ? <TouchableOpacity style={styles.action} onPress={() => router.push('/(auth)/club-manager-apply')}><Text style={styles.actionText}>Apply again</Text></TouchableOpacity> : null}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F6F7F4' },
  content: { padding: 20, paddingTop: 28, gap: 14, paddingBottom: 40 },
  eyebrow: { color: '#315C48', fontSize: 12, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' },
  title: { color: '#17251F', fontSize: 28, fontWeight: '800' },
  subtitle: { color: '#5E6B64', fontSize: 14, lineHeight: 21 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderColor: '#E2E7E2', borderWidth: 1, padding: 16, gap: 8 },
  status: { color: '#315C48', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  sectionTitle: { color: '#17251F', fontSize: 18, fontWeight: '700' },
  note: { color: '#38463E', backgroundColor: '#F2F4F1', borderRadius: 8, padding: 10, fontSize: 13 },
  approved: { color: '#315C48', fontSize: 13, fontWeight: '600' },
  action: { backgroundColor: '#315C48', padding: 12, borderRadius: 10, alignItems: 'center', marginTop: 4 },
  actionText: { color: '#FFFFFF', fontWeight: '700' },
  link: { color: '#315C48', fontWeight: '700', marginTop: 6 },
  error: { color: '#B42318', fontSize: 14 },
});
