import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/config';
import { apiRequest } from '@/lib/queryClient';
import { useUser } from '@/context/UserContext';
import { Button } from '@/components/ui/Button';

interface ClubOption {
  id: string;
  name: string;
}

export default function ClubManagerApply() {
  const { user, refreshUser } = useUser();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newClub, setNewClub] = useState(false);
  const [clubSearch, setClubSearch] = useState('');
  const [clubId, setClubId] = useState('');
  const [newClubName, setNewClubName] = useState('');
  const [saving, setSaving] = useState(false);
  const applicantName = user
    ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || ''
    : name.trim();

  const clubsQuery = useQuery({
    queryKey: ['/api/public/clubs', clubSearch],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/public/clubs?search=${encodeURIComponent(clubSearch.trim())}`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not search clubs');
      return response.json();
    },
    enabled: !newClub && clubSearch.trim().length >= 2,
    retry: false,
  });
  const clubs: ClubOption[] = clubsQuery.data?.clubs || [];
  const selectedClub = clubs.find((club) => club.id === clubId);

  const submit = async () => {
    if (!applicantName || (!user && (!email.trim() || password.length < 10))) {
      Alert.alert('Check your details', 'Enter your name, email, and a password of at least 10 characters.');
      return;
    }
    if (newClub ? newClubName.trim().length < 2 : !selectedClub) {
      Alert.alert('Choose a club', 'Select an existing club or enter the name of a new club.');
      return;
    }
    setSaving(true);
    try {
      const response = await apiRequest('/api/club-manager/applications', {
        method: 'POST',
        body: JSON.stringify({
          applicantName,
          email: user ? undefined : email.trim(),
          password: user ? undefined : password,
          requestNewClub: newClub,
          requestedClubName: newClub ? newClubName.trim() : selectedClub?.name,
          requestedClubId: newClub ? undefined : clubId,
        }),
      });
      if (!response?.success) throw new Error(response?.error || 'Could not submit application');
      await refreshUser();
      router.replace('/(auth)/club-manager-status');
    } catch (error: any) {
      Alert.alert('Application not sent', error?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>Club access</Text>
        <Text style={styles.title}>Apply to manage a club</Text>
        <Text style={styles.subtitle}>An administrator must approve your request before club manager tools are enabled.</Text>

        {!user && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Account details</Text>
            <Text style={styles.label}>Full name</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} autoComplete="name" placeholder="Your name" />
            <Text style={styles.label}>Email</Text>
            <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="name@example.com" />
            <Text style={styles.label}>Password</Text>
            <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder="At least 10 characters" />
            <Text style={styles.hint}>Already have a TeamHub account? Sign in first, then apply with that account.</Text>
            <TouchableOpacity onPress={() => router.push('/(auth)/login')}><Text style={styles.link}>Sign in</Text></TouchableOpacity>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Which club?</Text>
          <View style={styles.choiceRow}>
            <TouchableOpacity style={[styles.choice, !newClub && styles.choiceSelected]} onPress={() => { setNewClub(false); setClubId(''); }}>
              <Text style={[styles.choiceText, !newClub && styles.choiceTextSelected]}>Existing club</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.choice, newClub && styles.choiceSelected]} onPress={() => { setNewClub(true); setClubId(''); }}>
              <Text style={[styles.choiceText, newClub && styles.choiceTextSelected]}>New club</Text>
            </TouchableOpacity>
          </View>
          {newClub ? (
            <>
              <Text style={styles.label}>Proposed club name</Text>
              <TextInput style={styles.input} value={newClubName} onChangeText={setNewClubName} autoComplete="organization" placeholder="Club name" />
            </>
          ) : (
            <>
              <Text style={styles.label}>Search clubs</Text>
              <TextInput style={styles.input} value={clubSearch} onChangeText={(value) => { setClubSearch(value); setClubId(''); }} placeholder="Enter at least two letters" />
              {clubsQuery.isLoading && <Text style={styles.hint}>Searching clubs…</Text>}
              {clubsQuery.isError && <Text style={styles.error}>Could not load clubs. Check your connection and retry.</Text>}
              {clubs.map((club) => (
                <TouchableOpacity key={club.id} style={[styles.clubRow, club.id === clubId && styles.clubSelected]} onPress={() => setClubId(club.id)}>
                  <Text style={styles.clubText}>{club.name}</Text>
                  <Text style={styles.clubText}>{club.id === clubId ? 'Selected' : ''}</Text>
                </TouchableOpacity>
              ))}
              {clubSearch.trim().length >= 2 && !clubsQuery.isLoading && clubs.length === 0 && !clubsQuery.isError && <Text style={styles.hint}>No matching clubs. Choose new club if yours is not listed.</Text>}
            </>
          )}
          <View style={styles.submit}><Button title={saving ? 'Submitting…' : 'Submit for review'} onPress={submit} disabled={saving} /></View>
          <Text style={styles.hint}>A submitted application does not grant access until it is approved.</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: '#F6F7F4' },
  content: { padding: 20, paddingTop: 28, gap: 16, paddingBottom: 44 },
  eyebrow: { color: '#315C48', fontSize: 12, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' },
  title: { color: '#17251F', fontSize: 28, fontWeight: '800' },
  subtitle: { color: '#5E6B64', fontSize: 15, lineHeight: 22, marginBottom: 4 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, borderColor: '#E2E7E2', borderWidth: 1, padding: 16, gap: 10 },
  sectionTitle: { color: '#17251F', fontSize: 17, fontWeight: '700', marginBottom: 4 },
  label: { color: '#33413A', fontSize: 13, fontWeight: '600', marginTop: 4 },
  input: { borderWidth: 1, borderColor: '#D8DFD9', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, color: '#17251F', fontSize: 15, backgroundColor: '#FFFFFF' },
  hint: { color: '#68756E', fontSize: 12, lineHeight: 18 },
  link: { color: '#315C48', fontWeight: '700', marginTop: 1 },
  choiceRow: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, borderRadius: 10, borderWidth: 1, borderColor: '#D8DFD9', padding: 12, alignItems: 'center' },
  choiceSelected: { borderColor: '#315C48', backgroundColor: '#EFF5F0' },
  choiceText: { color: '#59665F', fontWeight: '600' },
  choiceTextSelected: { color: '#234A37' },
  clubRow: { borderWidth: 1, borderColor: '#E2E7E2', borderRadius: 10, padding: 12, flexDirection: 'row', justifyContent: 'space-between' },
  clubSelected: { borderColor: '#315C48', backgroundColor: '#EFF5F0' },
  clubText: { color: '#17251F', fontWeight: '600' },
  submit: { marginTop: 8 },
  error: { color: '#B42318', fontSize: 13 },
});
