import { useMemo, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/config';
import { apiRequest } from '@/lib/queryClient';
import { useUser } from '@/context/UserContext';

type AssignmentRow = {
  id: string;
  kind: 'player' | 'member';
  amountDue: number;
  amountPaid: number;
  status: string;
  dueDate?: string;
  fee?: { name?: string; dueDate?: string };
  player?: { name?: string };
};

const money = (pence: number) => `£${(Number(pence || 0) / 100).toFixed(2)}`;
const titleCase = (value: string) => value ? value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ') : 'Due';

export default function MyFeeAssignments() {
  const queryClient = useQueryClient();
  const { isCoach } = useUser();
  const [methodType, setMethodType] = useState<'card' | 'apple_pay' | 'google_pay' | 'bank_debit'>(Platform.OS === 'ios' ? 'apple_pay' : Platform.OS === 'android' ? 'google_pay' : 'card');
  const [methodLabel, setMethodLabel] = useState(Platform.OS === 'ios' ? 'Test Apple Pay' : Platform.OS === 'android' ? 'Test Google Pay' : 'Test card');
  const [refundAmounts, setRefundAmounts] = useState<Record<string, string>>({});
  const [refundDestinations, setRefundDestinations] = useState<Record<string, string>>({});
  const [checkoutRow, setCheckoutRow] = useState<AssignmentRow | null>(null);
  const [checkoutMode, setCheckoutMode] = useState<'saved' | 'new'>('new');
  const [checkoutMethodId, setCheckoutMethodId] = useState('');
  const [saveForLater, setSaveForLater] = useState(true);
  const [testLastFour, setTestLastFour] = useState('');
  const feesQuery = useQuery({
    queryKey: ['/api/fees/mine'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/fees/mine`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load your fees');
      return response.json();
    },
  });
  const methodsQuery = useQuery({
    queryKey: ['/api/payments/mock-methods'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/payments/mock-methods`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load payment options');
      return response.json();
    },
  });
  const paymentsQuery = useQuery({
    queryKey: ['/api/payments/history'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/payments/history`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load payment history');
      return response.json();
    },
  });
  const refundsQuery = useQuery({
    queryKey: ['/api/payments/refund-requests/mine'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/payments/refund-requests/mine`, { credentials: 'include' });
      if (!response.ok) throw new Error('Could not load refund requests');
      return response.json();
    },
  });
  const rows: AssignmentRow[] = useMemo(() => {
    const player = (feesQuery.data?.playerAssignments || []).map((row: any) => ({ ...row.assignment, dueDate: row.fee?.dueDate, kind: 'player' as const, fee: row.fee, player: row.player }));
    const member = (feesQuery.data?.memberAssignments || []).map((row: any) => ({ ...row.assignment, dueDate: row.fee?.dueDate, kind: 'member' as const, fee: row.fee }));
    return [...player, ...member].sort((a, b) => new Date(a.dueDate || 0).getTime() - new Date(b.dueDate || 0).getTime());
  }, [feesQuery.data]);
  const methods = methodsQuery.data?.methods || [];
  const mockEnabled = methodsQuery.data?.enabled !== false;
  const dueTotal = rows.reduce((sum, row) => sum + Math.max(0, Number(row.amountDue || 0) - Number(row.amountPaid || 0)), 0);

  const addMethod = useMutation({
    mutationFn: () => apiRequest('/api/payments/mock-methods', {
      method: 'POST',
      body: JSON.stringify({ type: methodType, label: methodLabel.trim() }),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['/api/payments/mock-methods'] }),
  });
  const pay = useMutation({
    mutationFn: ({ row, outcome, methodId, method, saveMethod }: { row: AssignmentRow; outcome: 'success' | 'failure'; methodId?: string; method?: any; saveMethod?: boolean }) => apiRequest('/api/payments/mock', {
      method: 'POST',
      body: JSON.stringify({ assignmentType: row.kind, assignmentId: row.id, outcome, methodId, method, saveMethod }),
    }),
    onSuccess: async () => {
      setCheckoutRow(null);
      await queryClient.invalidateQueries({ queryKey: ['/api/fees/mine'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/payments/history'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/payments/mock-methods'] });
    },
  });
  const openCheckout = (row: AssignmentRow) => {
    setCheckoutRow(row);
    setCheckoutMode(methods.length ? 'saved' : 'new');
    setCheckoutMethodId(methods[0]?.id ? String(methods[0].id) : '');
    setSaveForLater(true);
    setTestLastFour('');
  };
  const submitTestPayment = (outcome: 'success' | 'failure') => {
    if (!checkoutRow) return;
    const method = checkoutMode === 'new' ? { type: methodType, label: methodLabel.trim(), ...(testLastFour ? { lastFour: testLastFour } : {}) } : undefined;
    pay.mutate({
      row: checkoutRow,
      outcome,
      methodId: checkoutMode === 'saved' ? checkoutMethodId : undefined,
      method,
      saveMethod: checkoutMode === 'new' && saveForLater,
    });
  };
  const requestRefund = useMutation({
    mutationFn: (payment: any) => apiRequest('/api/payments/refund-requests', {
      method: 'POST',
      body: JSON.stringify({
        paymentId: payment.id,
        amount: Math.round(Number(refundAmounts[payment.id] || 0) * 100),
        destinationLabel: refundDestinations[payment.id]?.trim() || 'Original payment method',
      }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['/api/payments/refund-requests/mine'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/payments/history'] });
    },
  });

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>My fees</Text>
      <Text style={styles.summary}>Next fee total: {money(dueTotal)}</Text>
      <Text style={styles.caption}>Payments are simulated in development and test environments only. Do not enter real card or bank details.</Text>
      {feesQuery.isLoading ? <Text style={styles.muted}>Loading fee schedule…</Text> : feesQuery.isError ? <Text style={styles.error}>{feesQuery.error.message}</Text> : rows.length === 0 ? <Text style={styles.empty}>No fee payments are due.</Text> : rows.map((row) => {
        const remaining = Math.max(0, Number(row.amountDue || 0) - Number(row.amountPaid || 0));
        return (
          <View key={`${row.kind}-${row.id}`} style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.cardTitle}>{row.fee?.name || (row.kind === 'member' ? 'Coach fee' : 'Club fee')}</Text>
              <Text style={[styles.badge, row.status === 'paid' ? styles.paid : styles.pending]}>{titleCase(row.status)}</Text>
            </View>
            {row.player?.name ? <Text style={styles.muted}>{row.player.name}</Text> : null}
            <Text style={styles.detail}>Due {row.dueDate ? new Date(row.dueDate).toLocaleDateString() : 'date not set'} · {money(remaining)} remaining</Text>
            {remaining > 0 && (
              <TouchableOpacity style={[styles.payButton, (!mockEnabled || pay.isPending) && styles.disabled]} disabled={!mockEnabled || pay.isPending} onPress={() => openCheckout(row)}>
                <Text style={styles.payText}>Pay</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
      {pay.isError ? <Text style={styles.error}>{pay.error.message}</Text> : null}
      {mockEnabled ? (
        <View style={styles.methodCard}>
          <Text style={styles.cardTitle}>Test payment method</Text>
          <Text style={styles.caption}>Wallet buttons here are simulated labels, not Apple Pay or Google Pay transactions.</Text>
          <View style={styles.row}>
            {(['card', 'apple_pay', 'google_pay', 'bank_debit'] as const).map((type) => (
              <TouchableOpacity key={type} style={[styles.chip, methodType === type && styles.chipActive]} onPress={() => {
                setMethodType(type);
                if (type === 'apple_pay') setMethodLabel('Test Apple Pay');
                else if (type === 'google_pay') setMethodLabel('Test Google Pay');
                else if (type === 'bank_debit') setMethodLabel('Test bank debit');
                else setMethodLabel('Test card');
              }}>
                <Text style={[styles.chipText, methodType === type && styles.chipTextActive]}>{type.replace('_', ' ')}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput style={styles.input} value={methodLabel} onChangeText={setMethodLabel} maxLength={80} placeholder="Test method label" />
          <TouchableOpacity style={[styles.secondaryButton, (!methodLabel.trim() || addMethod.isPending) && styles.disabled]} disabled={!methodLabel.trim() || addMethod.isPending} onPress={() => addMethod.mutate()}>
            <Text style={styles.secondaryText}>{addMethod.isPending ? 'Saving…' : 'Save test method for later'}</Text>
          </TouchableOpacity>
          {methods.map((method: any) => <Text style={styles.muted} key={method.id}>Saved: {method.label || method.type}</Text>)}
          {addMethod.isError ? <Text style={styles.error}>{addMethod.error.message}</Text> : null}
        </View>
      ) : <Text style={styles.notice}>Payments are not enabled in this environment.</Text>}
      {isCoach && <View style={styles.methodCard}>
        <Text style={styles.cardTitle}>Payment history and refund requests</Text>
        {paymentsQuery.isLoading ? <Text style={styles.muted}>Loading payment history…</Text> : paymentsQuery.isError ? <Text style={styles.error}>{paymentsQuery.error.message}</Text> : (paymentsQuery.data?.payments || []).length === 0 ? <Text style={styles.muted}>No payments recorded yet.</Text> : (paymentsQuery.data?.payments || []).map((payment: any) => {
          const remaining = Math.max(0, Number(payment.amount || 0) - Number(payment.refundedAmount || 0));
          const refundable = Boolean(payment.memberFeeAssignmentId) && ['succeeded', 'partially_refunded'].includes(payment.status) && remaining > 0;
          return <View key={payment.id} style={styles.historyRow}>
            <Text style={styles.cardTitle}>{payment.feeName || 'Coach fee'} · {money(payment.amount)}</Text>
            <Text style={styles.muted}>{payment.status} · {payment.createdAt ? new Date(payment.createdAt).toLocaleDateString() : ''}</Text>
            {refundable && mockEnabled && <View style={styles.refundForm}>
              <TextInput style={styles.input} value={refundAmounts[payment.id] ?? (remaining / 100).toFixed(2)} onChangeText={(value) => setRefundAmounts((current) => ({ ...current, [payment.id]: value }))} keyboardType="decimal-pad" placeholder="Amount (£)" />
              <TextInput style={styles.input} value={refundDestinations[payment.id] ?? 'Original payment method'} onChangeText={(value) => setRefundDestinations((current) => ({ ...current, [payment.id]: value }))} placeholder="Refund destination label" />
              <TouchableOpacity style={styles.secondaryButton} disabled={requestRefund.isPending || Number(refundAmounts[payment.id] ?? (remaining / 100).toFixed(2)) <= 0 || Number(refundAmounts[payment.id] ?? (remaining / 100).toFixed(2)) * 100 > remaining} onPress={() => requestRefund.mutate(payment)}><Text style={styles.secondaryText}>Request test refund</Text></TouchableOpacity>
            </View>}
          </View>;
        })}
        {(refundsQuery.data?.requests || []).length > 0 && <View style={styles.refundList}>
          <Text style={styles.cardTitle}>Your refund requests</Text>
          {(refundsQuery.data?.requests || []).map((refund: any) => <Text key={refund.id} style={styles.muted}>{money(refund.amount)} · {refund.status} · {refund.destinationLabel}</Text>)}
        </View>}
        {requestRefund.isError ? <Text style={styles.error}>{requestRefund.error.message}</Text> : null}
        {!mockEnabled && <Text style={styles.caption}>Refund requests are only available in development and test environments.</Text>}
      </View>}
      <Modal visible={Boolean(checkoutRow)} transparent animationType="slide" onRequestClose={() => setCheckoutRow(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Test payment checkout</Text>
            <Text style={styles.caption}>Use test labels only. Do not enter real card numbers, bank details, or security codes.</Text>
            {checkoutRow && <Text style={styles.detail}>{checkoutRow.fee?.name || 'Club fee'} · {money(Math.max(0, checkoutRow.amountDue - checkoutRow.amountPaid))}</Text>}
            {methods.length > 0 && <View style={styles.row}>
              <TouchableOpacity style={[styles.chip, checkoutMode === 'saved' && styles.chipActive]} onPress={() => setCheckoutMode('saved')}><Text style={[styles.chipText, checkoutMode === 'saved' && styles.chipTextActive]}>Saved method</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.chip, checkoutMode === 'new' && styles.chipActive]} onPress={() => setCheckoutMode('new')}><Text style={[styles.chipText, checkoutMode === 'new' && styles.chipTextActive]}>New test method</Text></TouchableOpacity>
            </View>}
            {checkoutMode === 'saved' && methods.length > 0 ? methods.map((method: any) => (
              <TouchableOpacity key={method.id} style={[styles.methodOption, checkoutMethodId === String(method.id) && styles.chipActive]} onPress={() => setCheckoutMethodId(String(method.id))}>
                <Text style={styles.methodOptionText}>{method.label || method.type}</Text>
              </TouchableOpacity>
            )) : <>
              <View style={styles.row}>
                {(['card', 'bank_debit', 'apple_pay', 'google_pay'] as const).map((type) => <TouchableOpacity key={type} style={[styles.chip, methodType === type && styles.chipActive]} onPress={() => {
                  setMethodType(type);
                  setMethodLabel(type === 'apple_pay' ? 'Test Apple Pay' : type === 'google_pay' ? 'Test Google Pay' : type === 'bank_debit' ? 'Test bank debit' : 'Test card');
                }}><Text style={[styles.chipText, methodType === type && styles.chipTextActive]}>{type.replace('_', ' ')}</Text></TouchableOpacity>)}
              </View>
              <TextInput style={styles.input} value={methodLabel} onChangeText={setMethodLabel} maxLength={80} placeholder="Test method label" />
              {(methodType === 'card' || methodType === 'bank_debit') && <TextInput style={styles.input} value={testLastFour} onChangeText={(value) => setTestLastFour(value.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} placeholder="Optional test last four digits" />}
              <TouchableOpacity style={styles.saveToggle} onPress={() => setSaveForLater((current) => !current)}><Text style={styles.secondaryText}>Save this test method for later: {saveForLater ? 'On' : 'Off'}</Text></TouchableOpacity>
            </>}
            {pay.isError ? <Text style={styles.error}>{pay.error.message}</Text> : null}
            <View style={styles.row}>
              <TouchableOpacity style={styles.failureButton} disabled={pay.isPending || (checkoutMode === 'saved' && !checkoutMethodId) || (checkoutMode === 'new' && !methodLabel.trim())} onPress={() => submitTestPayment('failure')}><Text style={styles.failureText}>Test failure</Text></TouchableOpacity>
              <TouchableOpacity style={styles.payButton} disabled={pay.isPending || (checkoutMode === 'saved' && !checkoutMethodId) || (checkoutMode === 'new' && !methodLabel.trim())} onPress={() => submitTestPayment('success')}><Text style={styles.payText}>{pay.isPending ? 'Processing…' : 'Test success'}</Text></TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={() => setCheckoutRow(null)}><Text style={styles.muted}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 24, gap: 10 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: '#17251F' },
  summary: { color: '#315C48', fontSize: 15, fontWeight: '700' },
  caption: { color: '#68756E', fontSize: 12, lineHeight: 17 },
  muted: { color: '#68756E', fontSize: 13 },
  empty: { color: '#68756E', fontSize: 14, paddingVertical: 12 },
  error: { color: '#B42318', fontSize: 13 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E7E2', borderRadius: 14, padding: 14, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  cardTitle: { color: '#17251F', fontSize: 15, fontWeight: '700' },
  badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, fontSize: 11, fontWeight: '700', overflow: 'hidden' },
  paid: { color: '#245B3F', backgroundColor: '#E5F3E9' },
  pending: { color: '#83520B', backgroundColor: '#FFF1D3' },
  detail: { color: '#526158', fontSize: 13 },
  payButton: { backgroundColor: '#315C48', paddingVertical: 10, paddingHorizontal: 13, borderRadius: 9, alignItems: 'center', flex: 1 },
  payText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  failureButton: { borderWidth: 1, borderColor: '#D8DFD9', paddingVertical: 10, paddingHorizontal: 13, borderRadius: 9, alignItems: 'center', flex: 1 },
  failureText: { color: '#37453D', fontSize: 12, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  methodCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E7E2', borderRadius: 14, padding: 14, gap: 10 },
  historyRow: { borderTopWidth: 1, borderColor: '#EDF0EC', paddingTop: 9, marginTop: 3, gap: 5 },
  refundForm: { gap: 7, paddingTop: 4 },
  refundList: { borderTopWidth: 1, borderColor: '#EDF0EC', paddingTop: 9, marginTop: 4, gap: 6 },
  chip: { borderWidth: 1, borderColor: '#D8DFD9', paddingHorizontal: 9, paddingVertical: 7, borderRadius: 999 },
  chipActive: { backgroundColor: '#EFF5F0', borderColor: '#315C48' },
  chipText: { color: '#59665F', fontSize: 11, textTransform: 'capitalize' },
  chipTextActive: { color: '#234A37', fontWeight: '700' },
  input: { borderWidth: 1, borderColor: '#D8DFD9', borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, color: '#17251F' },
  secondaryButton: { borderWidth: 1, borderColor: '#315C48', borderRadius: 9, padding: 10, alignItems: 'center' },
  secondaryText: { color: '#315C48', fontWeight: '700', fontSize: 12 },
  notice: { backgroundColor: '#EEF1ED', padding: 12, borderRadius: 10, color: '#5E6B64', fontSize: 13 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(12, 24, 17, 0.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, gap: 12, paddingBottom: 28 },
  modalTitle: { color: '#17251F', fontSize: 19, fontWeight: '800' },
  methodOption: { borderWidth: 1, borderColor: '#D8DFD9', borderRadius: 9, padding: 11 },
  methodOptionText: { color: '#17251F', fontWeight: '600', fontSize: 13 },
  saveToggle: { borderRadius: 9, backgroundColor: '#EFF5F0', padding: 10, alignItems: 'center' },
  closeButton: { alignItems: 'center', padding: 6 },
});
