import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, TextInput, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { useQuery, useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useUser } from '@/context/UserContext';
import { API_BASE_URL } from '@/lib/config';
import { apiRequest } from '@/lib/queryClient';
import { invalidatePlayerData } from '@/lib/queryKeys';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import { DependentStatusBadges } from '@/components/dependents/DependentStatusBadges';

export default function Dependents() {
  const { user, refreshUser } = useUser();
  const [showAddModal, setShowAddModal] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [guardianPlayer, setGuardianPlayer] = useState<any>(null);
  const [guardianEmail, setGuardianEmail] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    dateOfBirth: new Date(new Date().getFullYear() - 10, 0, 1), // Default to 10 years ago
    teamCode: '',
  });

  const canAddPlayer = user?.roles?.includes('parent');

  // Fetch players
  const { data: playersData, isLoading: playersLoading } = useQuery({
    queryKey: ['/api/players/parent', user?.id],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/players/parent/${user?.id}`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: Boolean(user && canAddPlayer),
  });

  // Fetch teams
  const { data: teamsData } = useQuery({
    queryKey: ['/api/teams/club', user?.clubId],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/teams/club/${user?.clubId}`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: Boolean(user?.clubId),
  });

  const players = playersData?.players || [];
  const teams = teamsData?.teams || [];

  const { data: registrationsData } = useQuery({
    queryKey: ['/api/registrations/mine'],
    queryFn: () => apiRequest('/api/registrations/mine'),
    enabled: Boolean(user && canAddPlayer),
  });
  const { data: outstandingConsentData } = useQuery({
    queryKey: ['/api/consent/outstanding'],
    queryFn: () => apiRequest('/api/consent/outstanding'),
    enabled: Boolean(user && canAddPlayer),
  });
  const registrationByPlayer = new Map<string, any>(
    (registrationsData?.registrations ?? []).map((row: any) => [row.playerId, row]),
  );
  const outstandingByPlayer = new Set(
    (outstandingConsentData?.outstanding ?? [])
      .filter((item: any) => item.required)
      .map((item: any) => item.playerId),
  );

  const { data: guardiansData, isLoading: guardiansLoading } = useQuery({
    queryKey: ['/api/players', guardianPlayer?.id, 'guardians'],
    queryFn: () => apiRequest(`/api/players/${guardianPlayer.id}/guardians`),
    enabled: Boolean(guardianPlayer?.id),
  });

  const linkGuardianMutation = useMutation({
    mutationFn: () => apiRequest(`/api/players/${guardianPlayer.id}/guardians`, {
      method: 'POST',
      body: JSON.stringify({ email: guardianEmail.trim() }),
    }),
    onSuccess: async () => {
      setGuardianEmail('');
      await invalidatePlayerData({ userId: user?.id, clubId: user?.clubId, teamId: guardianPlayer?.teamId });
      Alert.alert('Parent linked', 'They can now access this dependant from their own account.');
    },
    onError: (error: Error) => Alert.alert('Unable to link parent', error.message),
  });

  const getPlayerTeam = (teamId: string) => {
    return teams.find((team: any) => team.id === teamId);
  };

  const getPlayerAge = (dateOfBirth: string) => {
    const today = new Date();
    const birthDate = new Date(dateOfBirth);
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  };

  const addPlayerMutation = useMutation({
    mutationFn: async (data: any) => {
      const result = await apiRequest('/api/players', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      if (!result.success) {
        throw new Error(result.error || 'Failed to add dependent');
      }
      return result;
    },
    onSuccess: async (result) => {
      // Server assigns clubId on the parent's first dependent; refresh user context to pick it up
      if (result.clubId && !user?.clubId) {
        await refreshUser();
      }

      // Refresh every screen that depends on player/team data (roster, counts, events, posts, fees)
      await invalidatePlayerData({ userId: user?.id, clubId: user?.clubId || result.clubId, teamId: result.player?.teamId });

      setShowAddModal(false);
      // Reset form with Date object, not empty string
      setFormData({ 
        name: '', 
        dateOfBirth: new Date(new Date().getFullYear() - 10, 0, 1), 
        teamCode: '' 
      });
      Alert.alert('Success', `${result.player?.name || 'Dependent'} added to ${result.team || 'team'}!`);
    },
    onError: (error: any) => {
      Alert.alert('Error', error.message || 'Failed to add dependent');
    },
  });

  const handleAddPlayer = () => {
    if (!formData.name || !formData.teamCode) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }

    // Format date as YYYY-MM-DD for the API (timezone-safe)
    const year = formData.dateOfBirth.getFullYear();
    const month = String(formData.dateOfBirth.getMonth() + 1).padStart(2, '0');
    const day = String(formData.dateOfBirth.getDate()).padStart(2, '0');
    const formattedDate = `${year}-${month}-${day}`;

    addPlayerMutation.mutate({
      name: formData.name,
      dateOfBirth: formattedDate,
      teamCode: formData.teamCode,
    });
  };

  const formatDisplayDate = (date: Date) => {
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>Dependents</Text>
          {canAddPlayer && (
            <TouchableOpacity
              style={styles.addButton}
              onPress={() => setShowAddModal(true)}
            >
              <Text style={styles.addButtonText}>+ Add</Text>
            </TouchableOpacity>
          )}
        </View>

        {playersLoading ? (
          <Text style={styles.loadingText}>Loading dependents...</Text>
        ) : players.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyTitle}>No Dependents Added</Text>
            <Text style={styles.emptyText}>
              Add your children to teams to start tracking their activities and events.
            </Text>
            {canAddPlayer && (
              <Button
                title="Add Your First Dependent"
                onPress={() => setShowAddModal(true)}
              />
            )}
          </View>
        ) : (
          <View style={styles.playersList}>
            {players.map((player: any) => {
              const team = getPlayerTeam(player.teamId);
              const age = getPlayerAge(player.dateOfBirth);
              const registration = registrationByPlayer.get(player.id);

              return (
                <TouchableOpacity
                  key={player.id}
                  style={styles.playerCard}
                  onPress={() => router.push(`/dependents/${player.id}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${player.name}`}
                >
                  <View style={styles.playerAvatar}>
                    <Text style={styles.playerInitials}>
                      {player.name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)}
                    </Text>
                  </View>
                  <View style={styles.playerInfo}>
                    <Text style={styles.playerName}>{player.name}</Text>
                    <Text style={styles.playerDetails}>
                      {team?.name || 'Unknown Team'} • Age {age}
                    </Text>
                    <DependentStatusBadges
                      membershipStatus={registration?.membershipStatus || player.membershipStatus}
                      registrationStatus={registration?.registrationStatus}
                      ready={registration?.ready}
                      trialExpiresAt={registration?.trialExpiresAt}
                      outstandingRequiredConsent={outstandingByPlayer.has(player.id)}
                      medicalComplete={registration?.medicalComplete}
                    />
                  </View>
                  <TouchableOpacity style={styles.guardiansButton} onPress={() => setGuardianPlayer(player)}>
                    <Text style={styles.guardiansButtonText}>Parents</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* Add Dependent Modal */}
      <Modal
        visible={showAddModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowAddModal(false)}
      >
        <KeyboardAvoidingView 
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalContent}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.modalTitle}>Add Dependent</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Name</Text>
              <TextInput
                style={styles.input}
                value={formData.name}
                onChangeText={(text) => setFormData({ ...formData, name: text })}
                placeholder="Child's name"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Date of Birth</Text>
              <TouchableOpacity
                style={styles.datePickerButton}
                onPress={() => setShowDatePicker(true)}
              >
                <Text style={styles.dateText}>
                  📅 {formatDisplayDate(formData.dateOfBirth)}
                </Text>
                <Text style={styles.changeText}>Change</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Team Code</Text>
              <TextInput
                style={styles.input}
                value={formData.teamCode}
                onChangeText={(text) => setFormData({ ...formData, teamCode: text })}
                placeholder="Enter 8-character team code"
                autoCapitalize="characters"
                maxLength={8}
              />
            </View>

              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelButton]}
                  onPress={() => setShowAddModal(false)}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.submitButton]}
                  onPress={handleAddPlayer}
                  disabled={addPlayerMutation.isPending}
                >
                  <Text style={styles.submitButtonText}>
                    {addPlayerMutation.isPending ? 'Adding...' : 'Add Dependent'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>

          {/* Date Picker */}
          <DateTimePickerModal
            isVisible={showDatePicker}
            mode="date"
            date={formData.dateOfBirth}
            maximumDate={new Date()} // Can't be born in the future
            onConfirm={(selectedDate: Date) => {
              setFormData({ ...formData, dateOfBirth: selectedDate });
              setShowDatePicker(false);
            }}
            onCancel={() => setShowDatePicker(false)}
          />
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={Boolean(guardianPlayer)}
        animationType="slide"
        transparent
        onRequestClose={() => setGuardianPlayer(null)}
      >
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Parents for {guardianPlayer?.name}</Text>
            <Text style={styles.guardianHelp}>
              Link another registered TeamHub parent to this existing dependant. They must register and select the Parent role first.
            </Text>
            {guardiansLoading ? (
              <Text style={styles.loadingText}>Loading parents...</Text>
            ) : (
              guardiansData?.guardians?.map((guardian: any) => (
                <View key={guardian.id} style={styles.guardianRow}>
                  <Text style={styles.guardianName}>
                    {[guardian.firstName, guardian.lastName].filter(Boolean).join(' ') || guardian.email}
                  </Text>
                  {guardian.primary && <Text style={styles.primaryLabel}>Primary</Text>}
                </View>
              ))
            )}
            <Text style={styles.label}>Registered parent email</Text>
            <TextInput
              style={styles.input}
              value={guardianEmail}
              onChangeText={setGuardianEmail}
              placeholder="parent@example.com"
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={() => setGuardianPlayer(null)}>
                <Text style={styles.cancelButtonText}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.submitButton]}
                disabled={!guardianEmail.trim() || linkGuardianMutation.isPending}
                onPress={() => linkGuardianMutation.mutate()}
              >
                <Text style={styles.submitButtonText}>{linkGuardianMutation.isPending ? 'Linking...' : 'Link Parent'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  addButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  addButtonText: {
    color: '#fff',
    fontWeight: '600',
  },
  loadingText: {
    textAlign: 'center',
    color: '#666',
    marginTop: 20,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  playersList: {
    gap: 12,
  },
  playerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#f9f9f9',
    borderRadius: 12,
  },
  playerAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#E3F2FD',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  playerInitials: {
    color: '#007AFF',
    fontSize: 16,
    fontWeight: '600',
  },
  playerInfo: {
    flex: 1,
  },
  playerName: {
    fontSize: 16,
    fontWeight: '500',
    marginBottom: 4,
  },
  playerDetails: {
    fontSize: 14,
    color: '#666',
  },
  guardiansButton: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: '#E3F2FD',
  },
  guardiansButtonText: {
    color: '#007AFF',
    fontSize: 12,
    fontWeight: '600',
  },
  guardianHelp: {
    color: '#666',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  guardianRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#e5e5e5',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  guardianName: {
    flex: 1,
    fontSize: 14,
    color: '#333',
  },
  primaryLabel: {
    color: '#007AFF',
    fontSize: 12,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 40,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 20,
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  modalButton: {
    flex: 1,
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#f5f5f5',
  },
  cancelButtonText: {
    color: '#333',
    fontWeight: '600',
  },
  submitButton: {
    backgroundColor: '#007AFF',
  },
  submitButtonText: {
    color: '#fff',
    fontWeight: '600',
  },
  datePickerButton: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 16,
    backgroundColor: '#f9f9f9',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dateText: {
    fontSize: 16,
    color: '#333',
  },
  changeText: {
    color: '#007AFF',
    fontSize: 14,
    fontWeight: '600',
  },
});
