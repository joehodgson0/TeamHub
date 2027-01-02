import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useUser } from '@/context/UserContext';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { WEB_APP_URL } from '@/lib/config';
import { DependentStatusBadges } from '@/components/dependents/DependentStatusBadges';
import {
  buildMedicalDraftPayload,
  canEditMedicalDetails,
  mapPlayerToMedicalForm,
  validateMedicalForm,
  type MedicalFormValues,
} from '@/lib/dependentMedicalForm';

type Policy = {
  id: string;
  title: string;
  required: boolean;
  currentVersion: number;
};

type ConsentResponse = {
  policyId: string;
  version: number;
  response: 'accepted' | 'declined';
  createdAt: string;
  guardianUserId: string;
};

function latestResponse(responses: ConsentResponse[], policyId: string, version: number) {
  return responses
    .filter((entry) => entry.policyId === policyId && entry.version === version)
    .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())[0];
}

export default function DependentDetailScreen() {
  const { playerId } = useLocalSearchParams<{ playerId: string }>();
  const { user } = useUser();
  const [medicalForm, setMedicalForm] = useState<MedicalFormValues>(mapPlayerToMedicalForm(null));
  const [profileForm, setProfileForm] = useState({
    firstName: '',
    lastName: '',
    townCity: '',
    countyRegion: '',
    postCode: '',
    country: 'United Kingdom',
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const registrationQuery = useQuery({
    queryKey: ['/api/registrations', playerId],
    queryFn: () => apiRequest(`/api/registrations/${playerId}`),
    enabled: Boolean(playerId),
  });
  const consentQuery = useQuery({
    queryKey: ['/api/players', playerId, 'consent'],
    queryFn: () => apiRequest(`/api/players/${playerId}/consent`),
    enabled: Boolean(playerId),
  });

  const player = registrationQuery.data?.player;
  const registration = registrationQuery.data?.registration;
  const readiness = registrationQuery.data?.readiness;
  const clubId = registration?.clubId;
  const policiesQuery = useQuery({
    queryKey: ['/api/clubs', clubId, 'policies'],
    queryFn: () => apiRequest(`/api/clubs/${clubId}/policies`),
    enabled: Boolean(clubId),
  });

  const medicalVisible = Boolean(player && ('doctorName' in player || 'additionalInformation' in player || 'doctorPhone' in player));
  const medicalEditable = canEditMedicalDetails({
    isGuardian: medicalVisible && Boolean(user?.roles?.includes('parent')),
    roles: user?.roles,
  });

  useEffect(() => {
    if (!player) return;
    setMedicalForm(mapPlayerToMedicalForm(player));
    setProfileForm({
      firstName: player.firstName || '',
      lastName: player.lastName || '',
      townCity: player.townCity || '',
      countyRegion: player.countyRegion || '',
      postCode: player.postCode || '',
      country: player.country || 'United Kingdom',
    });
  }, [player]);

  const outstandingRequiredConsent = Boolean(
    readiness?.outstandingConsent?.some((item: { required: boolean }) => item.required),
  );

  const responses: ConsentResponse[] = consentQuery.data?.responses ?? [];
  const policiesWithBody = useMemo(
    () => (policiesQuery.data?.policies ?? []).map((policy: Policy & { currentBody?: string }) => policy),
    [policiesQuery.data],
  );

  const saveDetails = useMutation({
    mutationFn: async () => {
      const errors = medicalEditable ? validateMedicalForm(medicalForm) : {};
      setFormErrors(errors);
      if (Object.keys(errors).length > 0) {
        throw new Error(Object.values(errors)[0]);
      }
      const payload: Record<string, unknown> = {
        firstName: profileForm.firstName.trim(),
        lastName: profileForm.lastName.trim(),
        townCity: profileForm.townCity.trim(),
        countyRegion: profileForm.countyRegion.trim(),
        postCode: profileForm.postCode.trim(),
        country: profileForm.country.trim(),
      };
      if (medicalEditable) Object.assign(payload, buildMedicalDraftPayload(medicalForm));
      return apiRequest(`/api/registrations/${playerId}/draft`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['/api/registrations', playerId] }),
        queryClient.invalidateQueries({ queryKey: ['/api/registrations/mine'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/players/parent'] }),
      ]);
      Alert.alert('Saved', 'This child\'s details have been updated.');
    },
    onError: (error: Error) => Alert.alert('Could not save details', error.message),
  });

  const respond = useMutation({
    mutationFn: ({ policyId, response }: { policyId: string; response: 'accepted' | 'declined' }) =>
      apiRequest(`/api/players/${playerId}/consent`, {
        method: 'POST',
        body: JSON.stringify({ policyId, response }),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['/api/players', playerId, 'consent'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/consent/outstanding'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/registrations', playerId] }),
        queryClient.invalidateQueries({ queryKey: ['/api/registrations/mine'] }),
      ]);
    },
    onError: (error: Error) => Alert.alert('Could not update consent', error.message),
  });

  if (registrationQuery.isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#2563EB" />
      </View>
    );
  }

  if (registrationQuery.isError || !player) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>This child's record could not be loaded.</Text>
      </View>
    );
  }

  const canRespondToConsent = medicalEditable;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: player.name || 'Child details', headerShown: true }} />
      <ScrollView contentContainerStyle={styles.content}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to dependents">
          <Text style={styles.backLink}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>{player.name}</Text>
        <DependentStatusBadges
          membershipStatus={readiness?.membershipStatus || registration?.membershipStatus}
          registrationStatus={readiness?.registrationStatus || registration?.registrationStatus}
          ready={readiness?.ready}
          trialExpiresAt={readiness?.trialExpiresAt || registration?.trialExpiresAt}
          outstandingRequiredConsent={outstandingRequiredConsent}
          medicalComplete={medicalVisible ? readiness?.medicalComplete : true}
          includeMedical={medicalVisible}
        />
        {readiness?.trialExpiresAt ? (
          <Text style={styles.meta}>Trial expires on {new Date(readiness.trialExpiresAt).toLocaleDateString('en-GB')}</Text>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Registration</Text>
          <Text style={styles.meta}>Forms: {readiness?.checks?.forms ? 'complete' : 'outstanding'}</Text>
          <Text style={styles.meta}>Required policies: {readiness?.checks?.requiredConsent ? 'accepted' : 'outstanding'}</Text>
          <Text style={styles.meta}>Payment schedule: {readiness?.checks?.paymentSchedule ? 'set up' : 'outstanding'}</Text>
          <Text style={styles.meta}>
            Initial payment or waiver: {readiness?.checks?.initialPaymentOrWaiver ? 'satisfied' : 'outstanding'}
          </Text>
          {medicalEditable ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(`${WEB_APP_URL}/registration/${playerId}`)}
              accessibilityRole="link"
            >
              <Text style={styles.link}>Complete full registration on web</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {medicalEditable ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Player details</Text>
            <Field label="First name" value={profileForm.firstName} onChangeText={(firstName) => setProfileForm({ ...profileForm, firstName })} />
            <Field label="Last name" value={profileForm.lastName} onChangeText={(lastName) => setProfileForm({ ...profileForm, lastName })} />
            <Field label="Town/City" value={profileForm.townCity} onChangeText={(townCity) => setProfileForm({ ...profileForm, townCity })} />
            <Field label="County/Region" value={profileForm.countyRegion} onChangeText={(countyRegion) => setProfileForm({ ...profileForm, countyRegion })} />
            <Field label="Post code" value={profileForm.postCode} onChangeText={(postCode) => setProfileForm({ ...profileForm, postCode })} />
            <Field label="Country" value={profileForm.country} onChangeText={(country) => setProfileForm({ ...profileForm, country })} />
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Player details</Text>
            <Text style={styles.meta}>{player.name}</Text>
            {player.dateOfBirth ? <Text style={styles.meta}>Date of birth: {String(player.dateOfBirth).slice(0, 10)}</Text> : null}
          </View>
        )}

        {medicalVisible ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Medical details</Text>
            {medicalEditable ? (
              <>
                <Field label="Conditions, allergies or medication" value={medicalForm.additionalRequirements} onChangeText={(additionalRequirements) => setMedicalForm({ ...medicalForm, additionalRequirements })} multiline />
                <Field label="Learning disability or extra support" value={medicalForm.declaredLearningDisability} onChangeText={(declaredLearningDisability) => setMedicalForm({ ...medicalForm, declaredLearningDisability })} />
                <Field label="GP / doctor name" value={medicalForm.doctorName} onChangeText={(doctorName) => setMedicalForm({ ...medicalForm, doctorName })} />
                <Field label="GP / doctor phone" value={medicalForm.doctorPhone} onChangeText={(doctorPhone) => setMedicalForm({ ...medicalForm, doctorPhone })} />
                <Field label="GP / doctor address" value={medicalForm.doctorAddress} onChangeText={(doctorAddress) => setMedicalForm({ ...medicalForm, doctorAddress })} />
                <Field label="Medical notes" value={medicalForm.additionalInformation} onChangeText={(additionalInformation) => setMedicalForm({ ...medicalForm, additionalInformation })} multiline />
                <Field label="Emergency contact first name" value={medicalForm.emergencyFirstName} onChangeText={(emergencyFirstName) => setMedicalForm({ ...medicalForm, emergencyFirstName })} error={formErrors.emergencyFirstName} />
                <Field label="Emergency contact last name" value={medicalForm.emergencyLastName} onChangeText={(emergencyLastName) => setMedicalForm({ ...medicalForm, emergencyLastName })} error={formErrors.emergencyLastName} />
                <Field label="Emergency contact mobile" value={medicalForm.emergencyPhone} onChangeText={(emergencyPhone) => setMedicalForm({ ...medicalForm, emergencyPhone })} error={formErrors.emergencyPhone} />
                <Field label="Emergency contact home phone" value={medicalForm.emergencyHomePhone} onChangeText={(emergencyHomePhone) => setMedicalForm({ ...medicalForm, emergencyHomePhone })} />
                <Field label="Emergency contact email" value={medicalForm.emergencyEmail} onChangeText={(emergencyEmail) => setMedicalForm({ ...medicalForm, emergencyEmail })} error={formErrors.emergencyEmail} />
              </>
            ) : (
              <>
                <Text style={styles.meta}>GP: {player.doctorName || 'Not provided'}</Text>
                <Text style={styles.meta}>Notes: {player.additionalInformation || player.additionalRequirements || 'Not provided'}</Text>
              </>
            )}
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Medical details</Text>
            <Text style={styles.meta}>Medical information is only available to the child's parent or authorised welfare staff.</Text>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Consent</Text>
          {policiesWithBody.length === 0 ? (
            <Text style={styles.meta}>This club has not published policies yet.</Text>
          ) : policiesWithBody.map((policy: Policy & { currentBody?: string }) => {
            const latest = latestResponse(responses, policy.id, policy.currentVersion);
            const alreadyAccepted = latest?.response === 'accepted';
            return (
              <View key={policy.id} style={styles.policy}>
                <Text style={styles.policyTitle}>{policy.title}</Text>
                <Text style={styles.meta}>{policy.required ? 'Required' : 'Optional'} · version {policy.currentVersion}</Text>
                {policy.currentBody ? <Text style={styles.policyBody}>{policy.currentBody}</Text> : null}
                <Text style={styles.meta}>Latest response: {latest ? latest.response : 'none for this version'}</Text>
                {canRespondToConsent && medicalEditable ? (
                  <View style={styles.row}>
                    <TouchableOpacity
                      style={[styles.smallButton, alreadyAccepted && styles.smallButtonDisabled]}
                      disabled={alreadyAccepted || respond.isPending}
                      onPress={() => respond.mutate({ policyId: policy.id, response: 'accepted' })}
                    >
                      <Text style={styles.smallButtonText}>{alreadyAccepted ? 'Accepted' : 'Accept'}</Text>
                    </TouchableOpacity>
                    {!policy.required ? (
                      <TouchableOpacity
                        style={styles.smallOutline}
                        disabled={latest?.response === 'declined' || respond.isPending}
                        onPress={() => respond.mutate({ policyId: policy.id, response: 'declined' })}
                      >
                        <Text style={styles.smallOutlineText}>{latest?.response === 'declined' ? 'Declined' : 'Decline'}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        {medicalEditable ? (
          <TouchableOpacity
            style={styles.saveButton}
            onPress={() => saveDetails.mutate()}
            disabled={saveDetails.isPending}
          >
            <Text style={styles.saveButtonText}>{saveDetails.isPending ? 'Saving...' : 'Save details'}</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  multiline,
  error,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  multiline?: boolean;
  error?: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && styles.multiline]}
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
      />
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, paddingBottom: 40, gap: 16 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', padding: 24 },
  backLink: { color: '#2563EB', fontWeight: '600', fontSize: 16 },
  title: { fontSize: 24, fontWeight: '700' },
  meta: { fontSize: 14, color: '#4B5563', marginTop: 4 },
  card: { backgroundColor: '#F9FAFB', borderRadius: 12, padding: 16 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  link: { color: '#2563EB', marginTop: 12, fontWeight: '600' },
  field: { marginBottom: 12 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 6, color: '#111827' },
  input: { borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, padding: 12, backgroundColor: '#fff', fontSize: 16 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  errorText: { color: '#B91C1C', marginTop: 8 },
  policy: { borderTopWidth: 1, borderTopColor: '#E5E7EB', paddingTop: 12, marginTop: 12 },
  policyTitle: { fontSize: 15, fontWeight: '600' },
  policyBody: { marginTop: 8, color: '#374151', lineHeight: 20 },
  row: { flexDirection: 'row', gap: 8, marginTop: 10 },
  smallButton: { backgroundColor: '#2563EB', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  smallButtonDisabled: { backgroundColor: '#93C5FD' },
  smallButtonText: { color: '#fff', fontWeight: '600' },
  smallOutline: { borderWidth: 1, borderColor: '#2563EB', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  smallOutlineText: { color: '#2563EB', fontWeight: '600' },
  saveButton: { backgroundColor: '#2563EB', borderRadius: 10, padding: 16, alignItems: 'center' },
  saveButtonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
