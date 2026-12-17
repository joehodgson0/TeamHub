import { useMemo, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/config';
import { apiRequest } from '@/lib/queryClient';

type FeeRow = {
  id: string;
  kind: 'player' | 'member';
  amountDue: number;
  amountPaid: number;
  dueDate?: string;
  status: string;
  fee?: { name?: string };
  player?: { name?: string };
  payer?: { firstName?: string; lastName?: string; email?: string };
};

const money = (pence: number) => `£${(Number(pence || 0) / 100).toFixed(2)}`;
const personName = (row: FeeRow) => row.player?.name || [row.payer?.firstName, row.payer?.lastName].filter(Boolean).join(' ') || row.payer?.email || (row.kind === 'member' ? 'Coach' : 'Player');

export default function ClubManagerFees({ clubId }: { clubId: string }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [audience, setAudience] = useState<'parent' | 'coach' | 'midweek' | 'custom'>('parent');
  const [frequency, setFrequency] = useState<'once' | 'weekly' | 'monthly' | 'custom'>('monthly');
  const [amount, setAmount] = useState('');
  const [dueDates, setDueDates] = useState('');
  const [targetType, setTargetType] = useState<'all' | 'teams'>('all');
  const [selectedTeams, setSelectedTeams] = useState<string[]>([]);
  const plansQuery = useQuery({
    queryKey: ['/api/club-manager/fees', clubId, 'plans'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/club-manager/fees/${clubId}/plans`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load fee schedules');
      return response.json();
    },
    enabled: Boolean(clubId),
  });
  const overviewQuery = useQuery({
    queryKey: ['/api/club-manager/fees', clubId, 'overview'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/club-manager/fees/${clubId}/overview`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load fee assignments');
      return response.json();
    },
    enabled: Boolean(clubId),
  });
  const teamsQuery = useQuery({
    queryKey: ['/api/teams/club', clubId],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/teams/club/${clubId}`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load club teams');
      return response.json();
    },
    enabled: Boolean(clubId),
  });
  const refundQuery = useQuery({
    queryKey: ['/api/club-manager/fees', clubId, 'refunds'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/club-manager/fees/${clubId}/refunds`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load refund requests');
      return response.json();
    },
    enabled: Boolean(clubId),
  });
  const payoutQuery = useQuery({
    queryKey: ['/api/club-manager/fees', clubId, 'payment-account'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/club-manager/fees/${clubId}/payment-account`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load Stripe payout setup');
      return response.json();
    },
    enabled: Boolean(clubId),
  });

  const teams = teamsQuery.data?.teams || [];
  const plans = plansQuery.data?.plans || [];
  const overview: FeeRow[] = useMemo(() => [
    ...(overviewQuery.data?.playerAssignments || []).map((row: any) => ({ ...row.assignment, kind: 'player' as const, fee: row.fee, player: row.player, payer: row.payer })),
    ...(overviewQuery.data?.memberAssignments || []).map((row: any) => ({ ...row.assignment, kind: 'member' as const, fee: row.fee, payer: row.payer })),
  ], [overviewQuery.data]);
  const refunds = refundQuery.data?.requests || [];
  const payoutAccount = payoutQuery.data?.account;
  const connectStripe = useMutation({
    mutationFn: async () => {
      const response = await apiRequest(`/api/club-manager/fees/${clubId}/payment-account/onboarding`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok || !result.url) throw new Error(result.error || 'Could not open Stripe setup');
      return result;
    },
    onSuccess: (result) => Linking.openURL(result.url),
  });

  const createPlan = useMutation({
    mutationFn: () => apiRequest(`/api/club-manager/fees/${clubId}/plans`, {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        description: description.trim() || undefined,
        audience,
        frequency,
        amount: Math.round(Number(amount) * 100),
        currency: 'GBP',
        dueDates: dueDates.split(',').map((value) => value.trim()).filter(Boolean),
        targetType: audience === 'coach' ? 'all' : targetType,
        targetIds: audience === 'coach' || targetType === 'all' ? [] : selectedTeams,
        active: true,
      }),
    }),
    onSuccess: async () => {
      setName('');
      setDescription('');
      setAmount('');
      setDueDates('');
      setSelectedTeams([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['/api/club-manager/fees', clubId, 'plans'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/club-manager/fees', clubId, 'overview'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/fees/mine'] }),
      ]);
    },
  });
  const cancel = useMutation({
    mutationFn: (row: FeeRow) => apiRequest(`/api/club-manager/fees/${clubId}/assignments/${row.id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ kind: row.kind }),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['/api/club-manager/fees', clubId, 'overview'] }),
  });
  const deactivate = useMutation({
    mutationFn: (planId: string) => apiRequest(`/api/club-manager/fees/${clubId}/plans/${planId}/deactivate`, { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['/api/club-manager/fees', clubId, 'plans'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/club-manager/fees', clubId, 'overview'] });
    },
  });
  const reviewRefund = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'issue' | 'reject' }) => apiRequest(`/api/club-manager/refunds/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['/api/club-manager/fees', clubId, 'refunds'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/payments/history'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/club-manager/fees', clubId, 'overview'] });
    },
  });

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Club fee controls</Text>
      <Text style={styles.caption}>Set parent, coach, midweek, and custom fees. Payments go to the club’s Stripe account; the club pays Stripe fees, and TeamHub receives only its configured commission.</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Club payouts with Stripe</Text>
        {payoutQuery.isLoading ? <Text style={styles.muted}>Checking Stripe setup…</Text> : payoutQuery.isError ? <Text style={styles.error}>Could not load Stripe payout setup.</Text> : <>
          <Text style={styles.muted}>{payoutAccount?.reOnboardingRequired ? 'New Stripe setup required' : payoutAccount?.ready ? 'Payouts ready' : payoutAccount?.connected ? 'Setup in progress' : 'Not connected'}{payoutAccount?.mode ? ` · ${payoutAccount.mode} mode` : ''}</Text>
          {payoutAccount?.reOnboardingRequired
            ? <Text style={styles.helper}>The previous Stripe setup can’t use the club-paid fee model. Complete new Stripe onboarding; previous payments remain linked to the old account.</Text>
            : payoutAccount?.connected && !payoutAccount.ready
              ? <Text style={styles.helper}>Finish Stripe identity and payout verification to accept fees.</Text>
              : null}
        </>}
        <TouchableOpacity style={[styles.primaryButton, connectStripe.isPending && styles.disabled]} disabled={connectStripe.isPending} onPress={() => connectStripe.mutate()}>
          <Text style={styles.primaryText}>{connectStripe.isPending ? 'Opening Stripe…' : payoutAccount?.ready ? 'Manage Stripe account' : payoutAccount?.reOnboardingRequired ? 'Set up new Stripe account' : payoutAccount?.connected ? 'Continue Stripe setup' : 'Connect Stripe'}</Text>
        </TouchableOpacity>
        {connectStripe.isError ? <Text style={styles.error}>{connectStripe.error.message}</Text> : null}
      </View>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Create a fee schedule</Text>
        <Text style={styles.label}>Schedule name</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Season fee" />
        <Text style={styles.label}>Description</Text>
        <TextInput style={styles.input} value={description} onChangeText={setDescription} placeholder="Optional details" />
        <Text style={styles.label}>Who pays?</Text>
        <View style={styles.choiceRow}>
          {([['parent', 'Parents'], ['coach', 'Coaches'], ['midweek', 'Midweek'], ['custom', 'Custom']] as const).map(([value, label]) => (
            <TouchableOpacity key={value} style={[styles.chip, audience === value && styles.chipActive]} onPress={() => { setAudience(value); if (value === 'coach') { setTargetType('all'); setSelectedTeams([]); } }}>
              <Text style={[styles.chipText, audience === value && styles.chipTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.label}>Payment frequency</Text>
        <View style={styles.choiceRow}>
          {([['once', 'One time'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['custom', 'Custom dates']] as const).map(([value, label]) => (
            <TouchableOpacity key={value} style={[styles.chip, frequency === value && styles.chipActive]} onPress={() => setFrequency(value)}>
              <Text style={[styles.chipText, frequency === value && styles.chipTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.label}>Amount per due date (£)</Text>
        <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="24.00" />
        <Text style={styles.label}>Due dates</Text>
        <TextInput style={styles.input} value={dueDates} onChangeText={setDueDates} placeholder="2027-01-10, 2027-02-10" autoCapitalize="none" />
        <Text style={styles.helper}>Enter ISO dates separated by commas. One date for a one-time fee.</Text>
        {audience !== 'coach' && <>
          <Text style={styles.label}>Recipients</Text>
          <View style={styles.choiceRow}>
            <TouchableOpacity style={[styles.chip, targetType === 'all' && styles.chipActive]} onPress={() => { setTargetType('all'); setSelectedTeams([]); }}>
              <Text style={[styles.chipText, targetType === 'all' && styles.chipTextActive]}>All eligible</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.chip, targetType === 'teams' && styles.chipActive]} onPress={() => setTargetType('teams')}>
              <Text style={[styles.chipText, targetType === 'teams' && styles.chipTextActive]}>Select teams</Text>
            </TouchableOpacity>
          </View>
          {targetType === 'teams' && (
            <View style={styles.choiceRow}>
              {teams.map((team: any) => {
                const selected = selectedTeams.includes(String(team.id));
                return <TouchableOpacity key={team.id} style={[styles.chip, selected && styles.chipActive]} onPress={() => setSelectedTeams((current) => selected ? current.filter((id) => id !== String(team.id)) : [...current, String(team.id)])}>
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>{team.name}</Text>
                </TouchableOpacity>;
              })}
              {!teamsQuery.isLoading && teams.length === 0 && <Text style={styles.helper}>No teams are available for this club.</Text>}
            </View>
          )}
        </>}
        <TouchableOpacity style={[styles.primaryButton, (!name.trim() || Number(amount) <= 0 || !dueDates.trim() || (targetType === 'teams' && selectedTeams.length === 0) || createPlan.isPending) && styles.disabled]} disabled={!name.trim() || Number(amount) <= 0 || !dueDates.trim() || (targetType === 'teams' && selectedTeams.length === 0) || createPlan.isPending} onPress={() => createPlan.mutate()}>
          <Text style={styles.primaryText}>{createPlan.isPending ? 'Creating…' : 'Create schedule and assign fees'}</Text>
        </TouchableOpacity>
        {createPlan.isError ? <Text style={styles.error}>{createPlan.error.message}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Current schedules</Text>
        {plansQuery.isLoading ? <Text style={styles.muted}>Loading schedules…</Text> : plansQuery.isError ? <Text style={styles.error}>{plansQuery.error.message}</Text> : plans.length === 0 ? <Text style={styles.muted}>No schedules yet.</Text> : plans.map((plan: any) => (
          <View key={plan.id} style={styles.planRow}>
            <View style={styles.itemHeader}>
              <View style={styles.itemCopy}>
                <Text style={styles.rowTitle}>{plan.name}</Text>
                <Text style={styles.muted}>{money(plan.amount)} · {plan.audience} · {plan.frequency} · {plan.dueDates?.length || 0} due dates · {plan.active === false ? 'inactive' : 'active'}</Text>
              </View>
              {plan.active !== false && <TouchableOpacity style={styles.cancelButton} disabled={deactivate.isPending} onPress={() => Alert.alert('Deactivate schedule?', 'Unpaid assignments will be cancelled. Paid or partially paid fees will not change.', [
                { text: 'Keep active', style: 'cancel' },
                { text: 'Deactivate', style: 'destructive', onPress: () => deactivate.mutate(String(plan.id)) },
              ])}><Text style={styles.cancelText}>Deactivate</Text></TouchableOpacity>}
            </View>
          </View>
        ))}
        {deactivate.isError ? <Text style={styles.error}>{deactivate.error.message}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Individual fee status</Text>
        {overviewQuery.isLoading ? <Text style={styles.muted}>Loading assignments…</Text> : overviewQuery.isError ? <Text style={styles.error}>{overviewQuery.error.message}</Text> : overview.length === 0 ? <Text style={styles.muted}>No fee assignments yet.</Text> : overview.map((row) => {
          const canCancel = !['paid', 'cancelled', 'canceled'].includes(row.status);
          return <View key={`${row.kind}-${row.id}`} style={styles.planRow}>
            <View style={styles.itemHeader}>
              <View style={styles.itemCopy}>
                <Text style={styles.rowTitle}>{personName(row)}</Text>
                <Text style={styles.muted}>{row.fee?.name || 'Club fee'} · {row.dueDate ? new Date(row.dueDate).toLocaleDateString() : 'No due date'}</Text>
                <Text style={styles.muted}>{money(row.amountPaid)} paid of {money(row.amountDue)} · {row.status}</Text>
              </View>
              {canCancel && <TouchableOpacity style={styles.cancelButton} disabled={cancel.isPending} onPress={() => cancel.mutate(row)}><Text style={styles.cancelText}>Cancel fee</Text></TouchableOpacity>}
            </View>
          </View>;
        })}
        {cancel.isError ? <Text style={styles.error}>{cancel.error.message}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Refund requests</Text>
        {refundQuery.isLoading ? <Text style={styles.muted}>Loading refund requests…</Text> : refundQuery.isError ? <Text style={styles.error}>{refundQuery.error.message}</Text> : refunds.length === 0 ? <Text style={styles.muted}>No refund requests.</Text> : refunds.map((refund: any) => (
          <View key={refund.id} style={styles.planRow}>
            <Text style={styles.rowTitle}>{money(refund.amount)} · {refund.status}</Text>
            <Text style={styles.muted}>Payment {refund.paymentId} · {refund.destinationLabel || 'Test destination'}</Text>
            {refund.status === 'pending' && <View style={styles.choiceRow}>
              <TouchableOpacity style={styles.cancelButton} disabled={reviewRefund.isPending} onPress={() => reviewRefund.mutate({ id: refund.id, decision: 'reject' })}><Text style={styles.cancelText}>Decline</Text></TouchableOpacity>
              <TouchableOpacity style={styles.primaryButtonSmall} disabled={reviewRefund.isPending} onPress={() => reviewRefund.mutate({ id: refund.id, decision: 'issue' })}><Text style={styles.primaryText}>Issue refund</Text></TouchableOpacity>
            </View>}
          </View>
        ))}
        {reviewRefund.isError ? <Text style={styles.error}>{reviewRefund.error.message}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12, marginBottom: 24 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: '#17251F' },
  caption: { color: '#68756E', fontSize: 12, lineHeight: 17 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E7E2', borderRadius: 14, padding: 14, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#17251F', marginBottom: 3 },
  label: { color: '#33413A', fontSize: 12, fontWeight: '600', marginTop: 4 },
  input: { borderWidth: 1, borderColor: '#D8DFD9', borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, color: '#17251F', fontSize: 14 },
  helper: { color: '#68756E', fontSize: 11, lineHeight: 16 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderWidth: 1, borderColor: '#D8DFD9', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  chipActive: { backgroundColor: '#EFF5F0', borderColor: '#315C48' },
  chipText: { color: '#59665F', fontSize: 11, textTransform: 'capitalize' },
  chipTextActive: { color: '#234A37', fontWeight: '700' },
  primaryButton: { backgroundColor: '#315C48', borderRadius: 9, padding: 12, alignItems: 'center', marginTop: 4 },
  primaryButtonSmall: { backgroundColor: '#315C48', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center' },
  primaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  planRow: { borderTopWidth: 1, borderColor: '#EDF0EC', paddingTop: 9, marginTop: 3, gap: 5 },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  itemCopy: { flex: 1, gap: 3 },
  rowTitle: { color: '#17251F', fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
  muted: { color: '#68756E', fontSize: 12, lineHeight: 17, textTransform: 'capitalize' },
  cancelButton: { borderWidth: 1, borderColor: '#E5B7B3', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  cancelText: { color: '#9A3029', fontSize: 11, fontWeight: '700' },
  error: { color: '#B42318', fontSize: 12 },
});
