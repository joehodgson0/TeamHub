import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CalendarDays, CircleDollarSign, ClipboardList, CreditCard, Plus, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { productName } from "@/brand/product";

type AnyRecord = Record<string, any>;
const listFrom = (value: any, keys: string[]): AnyRecord[] => {
  if (Array.isArray(value)) return value;
  for (const key of keys) if (Array.isArray(value?.[key])) return value[key];
  return [];
};
const cash = (pence: number | undefined) => `£${((Number(pence) || 0) / 100).toFixed(2)}`;
const dueDateLabel = (value?: string) => value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "No due date";
const statusTone = (status?: string) => status === "paid" || status === "completed" || status === "approved" ? "text-primary bg-primary/10" : status === "overdue" || status === "rejected" || status === "failed" ? "text-destructive bg-destructive/10" : "text-amber-800 bg-amber-100";

function LoadingRows() {
  return <div className="space-y-3" aria-label="Loading"><div className="h-16 animate-pulse rounded-lg bg-muted" /><div className="h-16 animate-pulse rounded-lg bg-muted" /><div className="h-16 animate-pulse rounded-lg bg-muted" /></div>;
}

function ErrorPanel({ retry, text = "This information could not be loaded." }: { retry: () => void; text?: string }) {
  return <div role="alert" className="flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 sm:flex-row sm:items-center"><p className="text-sm text-destructive">{text}</p><Button variant="outline" size="sm" onClick={retry}><RefreshCw className="mr-2 h-4 w-4" />Retry</Button></div>;
}

function StripePaymentForm({ payment, onComplete, onCancel }: {
  payment: AnyRecord;
  onComplete: () => void;
  onCancel: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!stripe || !elements || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: `${window.location.origin}/payment-success?payment_id=${encodeURIComponent(payment.paymentId)}`,
        },
        redirect: "if_required",
      });
      if (result.error) throw new Error(result.error.message || "Stripe could not confirm this payment.");
      if (result.paymentIntent?.status === "succeeded") {
        const response = await apiRequest("POST", "/api/payments/confirm-intent", {
          paymentId: payment.paymentId,
          paymentIntentId: result.paymentIntent.id,
        });
        const confirmed = await response.json();
        if (!response.ok || !confirmed.success) throw new Error(confirmed.error || "Payment completed but could not be confirmed.");
      } else if (result.paymentIntent?.status !== "processing") {
        throw new Error("The payment has not completed yet.");
      }
      onComplete();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Stripe could not confirm this payment.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return <form onSubmit={submit} className="space-y-5">
    <PaymentElement options={{ layout: "tabs" }} />
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
      <Button type="submit" disabled={!stripe || !elements || isSubmitting}>{isSubmitting ? "Processing…" : "Pay securely"}</Button>
    </div>
  </form>;
}

const mockPaymentsAllowedInThisBuild = import.meta.env.DEV && !import.meta.env.PROD;

function MyFees() {
  const mine = useQuery({ queryKey: ["/api/fees/mine"] });
  const methodsQuery = useQuery({
    queryKey: ["/api/payments/mock-methods"],
    enabled: mockPaymentsAllowedInThisBuild,
  });
  const paymentConfigQuery = useQuery({ queryKey: ["/api/payments/config"] });
  const [newMethodLabel, setNewMethodLabel] = useState("");
  const [methodType, setMethodType] = useState("card");
  const [checkoutAssignment, setCheckoutAssignment] = useState<AnyRecord | null>(null);
  const [checkoutMode, setCheckoutMode] = useState<"saved" | "new">("new");
  const [checkoutMethodId, setCheckoutMethodId] = useState("");
  const [saveForLater, setSaveForLater] = useState(true);
  const [saveCardForLater, setSaveCardForLater] = useState(false);
  const [stripePayment, setStripePayment] = useState<AnyRecord | null>(null);
  const [testLastFour, setTestLastFour] = useState("");
  const source = mine.data as AnyRecord | undefined;
  const assignments = [
    ...listFrom(source?.playerAssignments, []).map((row) => ({
      ...row.assignment,
      fee: row.fee,
      player: row.player,
      dueDate: row.fee?.dueDate,
      assignmentType: "player",
    })),
    ...listFrom(source?.memberAssignments, []).map((row) => ({
      ...row.assignment,
      fee: row.fee,
      payer: row.payer,
      dueDate: row.fee?.dueDate,
      assignmentType: "member",
    })),
  ];
  const methods = listFrom(methodsQuery.data, ["methods", "mockMethods", "items"]);
  const mockEnabled = mockPaymentsAllowedInThisBuild && (methodsQuery.data as AnyRecord | undefined)?.enabled === true;
  const paymentConfig = paymentConfigQuery.data as AnyRecord | undefined;
  const stripePromise = useMemo(
    () => paymentConfig?.publishableKey
      ? loadStripe(
          paymentConfig.publishableKey,
          stripePayment?.stripeAccountId ? { stripeAccount: stripePayment.stripeAccountId } : undefined,
        )
      : null,
    [paymentConfig?.publishableKey, stripePayment?.stripeAccountId],
  );
  const paymentMutation = useMutation({
    mutationFn: async ({ assignment, outcome, methodId, method, saveMethod }: { assignment: AnyRecord; outcome: "success" | "failure"; methodId?: string; method?: AnyRecord; saveMethod?: boolean }) => {
      const response = await apiRequest("POST", "/api/payments/mock", {
        assignmentType: assignment.assignmentType,
        assignmentId: assignment.id,
        methodId,
        method,
        saveMethod,
        outcome,
      });
      return response.json();
    },
    onSuccess: async () => {
      setCheckoutAssignment(null);
      await queryClient.invalidateQueries({ queryKey: ["/api/fees/mine"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/payments/history"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/payments/refund-requests/mine"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/payments/mock-methods"] });
    },
  });
  const stripeIntentMutation = useMutation({
    mutationFn: async (assignment: AnyRecord) => {
      const response = await apiRequest("POST", "/api/payments/intent", {
        assignmentKind: assignment.assignmentType,
        assignmentId: assignment.id,
        saveForLater: saveCardForLater,
      });
      const data = await response.json();
      if (!response.ok || !data.paymentIntentClientSecret) throw new Error(data.error || "Stripe checkout could not be started.");
      return data;
    },
    onSuccess: (data) => setStripePayment(data),
  });
  const addMethodMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/payments/mock-methods", { type: methodType, label: newMethodLabel.trim() });
      return response.json();
    },
    onSuccess: async () => {
      setNewMethodLabel("");
      await queryClient.invalidateQueries({ queryKey: ["/api/payments/mock-methods"] });
    },
  });
  const removeMethodMutation = useMutation({
    mutationFn: async (id: string | number) => apiRequest("DELETE", `/api/payments/mock-methods/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/payments/mock-methods"] }),
  });
  const pendingTotal = assignments.filter((a) => !["paid", "cancelled", "canceled"].includes(a.status)).reduce((sum, a) => sum + Math.max(0, Number(a.amountDue || 0) - Number(a.amountPaid || 0)), 0);
  const openCheckout = (assignment: AnyRecord) => {
    setCheckoutAssignment(assignment);
    setCheckoutMode(methods.length ? "saved" : "new");
    setCheckoutMethodId(methods[0]?.id ? String(methods[0].id) : "");
    setTestLastFour("");
    setSaveForLater(true);
    if (!newMethodLabel) setNewMethodLabel(methodType === "apple_pay" ? "Test Apple Pay" : methodType === "google_pay" ? "Test Google Pay" : "Test payment method");
  };
  const runTestPayment = (outcome: "success" | "failure") => {
    if (!checkoutAssignment) return;
    const method = checkoutMode === "new" ? {
      type: methodType,
      label: newMethodLabel.trim(),
      ...(testLastFour ? { lastFour: testLastFour } : {}),
    } : undefined;
    paymentMutation.mutate({
      assignment: checkoutAssignment,
      outcome,
      methodId: checkoutMode === "saved" ? checkoutMethodId : undefined,
      method,
      saveMethod: checkoutMode === "new" && saveForLater,
    });
  };

  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-3">
      <Card><CardContent className="flex items-center gap-3 p-4"><div className="rounded-lg bg-primary/10 p-2 text-primary"><ClipboardList className="h-5 w-5" /></div><div><p className="text-xs text-muted-foreground">Fee items</p><p className="text-xl font-bold">{assignments.length}</p></div></CardContent></Card>
      <Card><CardContent className="flex items-center gap-3 p-4"><div className="rounded-lg bg-amber-100 p-2 text-amber-800"><CircleDollarSign className="h-5 w-5" /></div><div><p className="text-xs text-muted-foreground">Still due</p><p className="text-xl font-bold">{cash(pendingTotal)}</p></div></CardContent></Card>
      <Card><CardContent className="flex items-center gap-3 p-4"><div className="rounded-lg bg-secondary p-2"><CreditCard className="h-5 w-5" /></div><div><p className="text-xs text-muted-foreground">{mockEnabled ? "Test methods" : "Secure checkout"}</p><p className="text-xl font-bold">{mockEnabled ? methods.length : paymentConfig?.enabled ? "Stripe" : "Unavailable"}</p></div></CardContent></Card>
    </div>
    <Card><CardHeader><CardTitle className="text-lg">Your fee assignments</CardTitle><CardDescription>Payments go directly to the club’s Stripe account. The club covers Stripe processing fees. {productName} does not store card or bank details.</CardDescription></CardHeader><CardContent className="space-y-3">
      {paymentConfig?.enabled && <label className="flex items-center gap-2 rounded-lg bg-muted/50 p-3 text-sm"><input type="checkbox" checked={saveCardForLater} onChange={(e) => setSaveCardForLater(e.target.checked)} />Save my card securely with this club’s Stripe account for future payments</label>}
      {mine.isLoading ? <LoadingRows /> : mine.isError ? <ErrorPanel retry={() => mine.refetch()} /> : assignments.length === 0 ? <div className="rounded-lg border border-dashed p-8 text-center"><Users className="mx-auto mb-3 h-7 w-7 text-primary" /><p className="font-semibold">No fees assigned</p><p className="mt-1 text-sm text-muted-foreground">New club fees will appear here when assigned.</p></div> : assignments.map((assignment) => {
        const fee = assignment.fee ?? {};
        const due = Math.max(0, Number(assignment.amountDue || 0) - Number(assignment.amountPaid || 0));
        return <div key={assignment.id} className="flex flex-col gap-4 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{fee.name || assignment.feeName || assignment.name || "Club fee"}</h3><Badge className={`border-0 capitalize ${statusTone(assignment.status)}`}>{assignment.status || "due"}</Badge></div><p className="mt-1 text-sm text-muted-foreground">{assignment.player?.name || assignment.payer?.name || assignment.playerName || ""}{assignment.dueDate ? ` · Due ${dueDateLabel(assignment.dueDate)}` : ""}</p><p className="mt-2 text-sm"><span className="font-semibold">{cash(assignment.amountPaid)}</span><span className="text-muted-foreground"> paid of {cash(assignment.amountDue)}</span></p></div>
          {due > 0 && <div className="flex flex-wrap items-center gap-2"><span className="mr-1 text-sm font-semibold">Due {cash(due)}</span>{paymentConfig?.enabled && <Button size="sm" disabled={stripeIntentMutation.isPending} onClick={() => stripeIntentMutation.mutate(assignment)}>{stripeIntentMutation.isPending ? "Opening…" : "Pay securely"}</Button>}{import.meta.env.DEV && mockEnabled && <Button size="sm" variant="outline" disabled={paymentMutation.isPending} onClick={() => openCheckout(assignment)}>Test simulation</Button>}</div>}
        </div>;
      })}
      {paymentMutation.isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">Test payment could not be recorded: {paymentMutation.error.message}</p>}
      {stripeIntentMutation.isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{stripeIntentMutation.error.message}</p>}
      {!paymentConfig?.enabled && <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">{paymentConfig?.message || "Stripe checkout is not enabled in this environment."}</p>}
    </CardContent></Card>
      {import.meta.env.DEV && mockEnabled && <Card><CardHeader><CardTitle className="text-lg">Test payment simulator</CardTitle><CardDescription>For development/testing only. These success and failure controls do not charge a card and never collect card or bank details.</CardDescription></CardHeader><CardContent className="space-y-4">
      {methodsQuery.isLoading ? <div className="h-10 animate-pulse rounded bg-muted" /> : methodsQuery.isError ? <ErrorPanel retry={() => methodsQuery.refetch()} /> : methods.length === 0 ? <p className="text-sm text-muted-foreground">No test methods added yet.</p> : <div className="space-y-2">{methods.map((method) => <div key={method.id} className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2"><span className="text-sm font-medium">{method.label || method.name || "Mock method"}</span><Button size="sm" variant="ghost" disabled={removeMethodMutation.isPending} onClick={() => removeMethodMutation.mutate(method.id)}>Remove</Button></div>)}</div>}
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (newMethodLabel.trim()) addMethodMutation.mutate(); }}>
        <Label htmlFor="mock-method-label" className="sr-only">Test method label</Label>
        <select aria-label="Test payment method type" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={methodType} onChange={(e) => setMethodType(e.target.value)}>
          <option value="card">Card</option><option value="apple_pay">Apple Pay</option><option value="google_pay">Google Pay</option><option value="bank_debit">Bank debit</option>
        </select>
        <Input id="mock-method-label" value={newMethodLabel} onChange={(e) => setNewMethodLabel(e.target.value)} placeholder="Label, e.g. Test wallet" maxLength={60} />
        <Button type="submit" variant="outline" disabled={!newMethodLabel.trim() || addMethodMutation.isPending}><Plus className="mr-2 h-4 w-4" />Add test method</Button>
      </form>
      {addMethodMutation.isError && <p role="alert" className="text-sm text-destructive">{addMethodMutation.error.message}</p>}
     </CardContent></Card>}
     <Dialog open={Boolean(stripePayment)} onOpenChange={(open) => { if (!open) setStripePayment(null); }}>
       <DialogContent className="sm:max-w-xl">
         <DialogHeader>
           <DialogTitle>Pay securely with Stripe</DialogTitle>
           <DialogDescription>Your payment details go directly to Stripe. {productName} does not receive or store card or bank details.</DialogDescription>
         </DialogHeader>
         {stripePayment && stripePromise && <div className="space-y-4">
           <p className="rounded-lg bg-muted/50 p-3 text-sm">Amount due: <strong>{cash(stripePayment.amount)}</strong></p>
          <Elements stripe={stripePromise} options={{
             clientSecret: stripePayment.paymentIntentClientSecret,
             ...(stripePayment.customerSessionClientSecret
               ? { customerSessionClientSecret: stripePayment.customerSessionClientSecret }
               : {}),
             appearance: { theme: "stripe" },
           }}>
             <StripePaymentForm
               payment={stripePayment}
               onCancel={() => setStripePayment(null)}
               onComplete={async () => {
                 setStripePayment(null);
                 await queryClient.invalidateQueries({ queryKey: ["/api/fees/mine"], refetchType: "all" });
                 await queryClient.invalidateQueries({ queryKey: ["/api/payments/history"], refetchType: "all" });
               }}
             />
           </Elements>
         </div>}
         {stripePayment && !stripePromise && <p role="alert" className="text-sm text-destructive">Stripe payment configuration is incomplete.</p>}
       </DialogContent>
     </Dialog>
     <Dialog open={Boolean(checkoutAssignment)} onOpenChange={(open) => { if (!open) setCheckoutAssignment(null); }}>
       <DialogContent>
         <DialogHeader>
            <DialogTitle>Test payment simulation</DialogTitle>
           <DialogDescription>Use test-only labels and optional last four digits. Never enter a real card number, bank account, or security code.</DialogDescription>
         </DialogHeader>
         {checkoutAssignment && <div className="space-y-4">
           <div className="rounded-lg bg-muted/50 p-3 text-sm"><span className="font-semibold">{checkoutAssignment.fee?.name || checkoutAssignment.feeName || "Club fee"}</span><span className="ml-2 text-muted-foreground">Due {cash(Math.max(0, Number(checkoutAssignment.amountDue || 0) - Number(checkoutAssignment.amountPaid || 0)))}</span></div>
           <div className="space-y-2"><Label htmlFor="checkout-mode">Payment method</Label><select id="checkout-mode" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={checkoutMode} onChange={(e) => setCheckoutMode(e.target.value as "saved" | "new")}>
             {methods.length > 0 && <option value="saved">Use a saved test method</option>}
             <option value="new">Add a test method</option>
           </select></div>
           {checkoutMode === "saved" ? <div className="space-y-2"><Label htmlFor="checkout-saved-method">Saved method</Label><select id="checkout-saved-method" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={checkoutMethodId} onChange={(e) => setCheckoutMethodId(e.target.value)}>{methods.map((method) => <option key={method.id} value={String(method.id)}>{method.label || method.type}</option>)}</select></div> : <>
             <div className="space-y-2"><Label htmlFor="checkout-method-type">Test method type</Label><select id="checkout-method-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={methodType} onChange={(e) => setMethodType(e.target.value)}><option value="card">Card</option><option value="bank_debit">Bank debit</option><option value="apple_pay">Apple Pay simulation</option><option value="google_pay">Google Pay simulation</option></select></div>
             <div className="space-y-2"><Label htmlFor="checkout-method-label">Test method label</Label><Input id="checkout-method-label" value={newMethodLabel} onChange={(e) => setNewMethodLabel(e.target.value)} maxLength={80} placeholder="Test card or wallet" /></div>
             {(methodType === "card" || methodType === "bank_debit") && <div className="space-y-2"><Label htmlFor="checkout-last-four">Optional test last four digits</Label><Input id="checkout-last-four" value={testLastFour} onChange={(e) => setTestLastFour(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} placeholder="1234" /></div>}
             <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveForLater} onChange={(e) => setSaveForLater(e.target.checked)} />Save this test method for later</label>
           </>}
           {paymentMutation.isError && <p role="alert" className="text-sm text-destructive">{paymentMutation.error.message}</p>}
         </div>}
         <DialogFooter className="gap-2 sm:gap-2">
           <Button variant="outline" disabled={paymentMutation.isPending || (checkoutMode === "saved" && !checkoutMethodId) || (checkoutMode === "new" && !newMethodLabel.trim())} onClick={() => runTestPayment("failure")}>Test failure</Button>
           <Button disabled={paymentMutation.isPending || (checkoutMode === "saved" && !checkoutMethodId) || (checkoutMode === "new" && !newMethodLabel.trim())} onClick={() => runTestPayment("success")}>{paymentMutation.isPending ? "Processing…" : "Test success"}</Button>
         </DialogFooter>
       </DialogContent>
     </Dialog>
  </div>;
}

function ManagerFees({ clubId, highlightedAssignmentId, canMutateFees }: { clubId: string; highlightedAssignmentId: string; canMutateFees: boolean }) {
  const teamsQuery = useQuery({ queryKey: [`/api/teams/club/${clubId}`], enabled: !!clubId && canMutateFees });
  const plansQuery = useQuery({ queryKey: [`/api/club-manager/fees/${clubId}/plans`], enabled: !!clubId && canMutateFees });
  const overviewQuery = useQuery({ queryKey: [`/api/club-manager/fees/${clubId}/overview`], enabled: !!clubId });
  const refundsQuery = useQuery({ queryKey: [`/api/club-manager/fees/${clubId}/refunds`], enabled: !!clubId && canMutateFees });
  const payoutQuery = useQuery({ queryKey: [`/api/club-manager/fees/${clubId}/payment-account`], enabled: !!clubId && canMutateFees });
  const [planName, setPlanName] = useState("");
  const [description, setDescription] = useState("");
  const [audience, setAudience] = useState("parent");
  const [frequency, setFrequency] = useState("monthly");
  const [amount, setAmount] = useState("");
  const [dueDates, setDueDates] = useState("");
  const [targetType, setTargetType] = useState("all");
  const [targetIds, setTargetIds] = useState<string[]>([]);
  const plans = listFrom(plansQuery.data, ["plans", "items"]);
  const teams = listFrom(teamsQuery.data, ["teams", "items"]);
  const overviewData = overviewQuery.data as AnyRecord | undefined;
  const overview = [
    ...listFrom(overviewData?.playerAssignments, []).map((row) => ({
      ...row.assignment,
      fee: row.fee,
      player: row.player,
      payer: row.payer,
      team: row.team,
      dueDate: row.fee?.dueDate,
      kind: "player",
    })),
    ...listFrom(overviewData?.memberAssignments, []).map((row) => ({
      ...row.assignment,
      fee: row.fee,
      payer: row.payer,
      dueDate: row.fee?.dueDate,
      kind: "member",
    })),
  ];
  const refundRequests = listFrom(refundsQuery.data, ["refundRequests", "refunds", "items"]);
  const payoutAccount = (payoutQuery.data as AnyRecord | undefined)?.account as AnyRecord | undefined;
  const connectStripe = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/club-manager/fees/${clubId}/payment-account/onboarding`, {});
      const data = await response.json();
      if (!response.ok || !data.url) throw new Error(data.error || "Could not open Stripe setup.");
      return data;
    },
    onSuccess: (data) => window.location.assign(data.url),
  });
  const createPlan = useMutation({
    mutationFn: async (event: FormEvent) => {
      event.preventDefault();
      const response = await apiRequest("POST", `/api/club-manager/fees/${clubId}/plans`, {
        name: planName.trim(), description: description.trim(), audience, frequency, amount: Math.round(Number(amount) * 100),
        dueDates: dueDates.split(",").map((date) => date.trim()).filter(Boolean), targetType,
        targetIds, active: true,
      });
      return response.json();
    },
    onSuccess: async () => {
      setPlanName(""); setDescription(""); setAmount(""); setDueDates(""); setTargetIds([]);
      await queryClient.invalidateQueries({ queryKey: [`/api/club-manager/fees/${clubId}/plans`] });
      await queryClient.invalidateQueries({ queryKey: [`/api/club-manager/fees/${clubId}/overview`] });
    },
  });
  const cancel = useMutation({
    mutationFn: async (assignment: AnyRecord) => apiRequest("POST", `/api/club-manager/fees/${clubId}/assignments/${assignment.id}/cancel`, { kind: assignment.kind }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/club-manager/fees/${clubId}/overview`] }),
  });
  const deactivate = useMutation({
    mutationFn: async (planId: string) => {
      const response = await apiRequest("POST", `/api/club-manager/fees/${clubId}/plans/${planId}/deactivate`);
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [`/api/club-manager/fees/${clubId}/plans`] });
      await queryClient.invalidateQueries({ queryKey: [`/api/club-manager/fees/${clubId}/overview`] });
    },
  });
  const reviewRefund = useMutation({
    mutationFn: async ({ id, decision }: { id: string | number; decision: "issue" | "reject" }) => {
      const response = await apiRequest("POST", `/api/club-manager/refunds/${id}/review`, { decision });
      return response.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/club-manager/fees/${clubId}/refunds`] }),
  });
  if (!clubId) return <div className="rounded-xl border border-dashed p-8 text-center"><Building2Notice /><p className="mt-3 font-semibold">Choose an active club</p><p className="mt-1 text-sm text-muted-foreground">Club access is required to set fee schedules.</p></div>;
  if (!canMutateFees) {
    return <Card><CardHeader><CardTitle className="text-lg">Individual fee status</CardTitle><CardDescription>Outstanding balances for this club. Finance staff can review amounts without changing schedules.</CardDescription></CardHeader><CardContent className="space-y-3">
      {overviewQuery.isLoading ? <LoadingRows /> : overviewQuery.isError ? <ErrorPanel retry={() => overviewQuery.refetch()} /> : overview.length === 0 ? <p className="rounded-lg border border-dashed p-7 text-center text-sm text-muted-foreground">Assignments will appear here once fees are allocated.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead><tr className="border-b text-xs uppercase tracking-wider text-muted-foreground"><th className="px-3 py-3">Member</th><th className="px-3 py-3">Fee</th><th className="px-3 py-3">Due</th><th className="px-3 py-3">Paid / due</th><th className="px-3 py-3">Status</th></tr></thead><tbody>{overview.map((assignment) => <tr className={`border-b last:border-0 ${assignment.id === highlightedAssignmentId ? "bg-primary/10" : ""}`} key={assignment.id} data-testid={`fee-assignment-${assignment.id}`}><td className="px-3 py-3 font-medium">{assignment.player?.name || "Member"}</td><td className="px-3 py-3">{assignment.fee?.name || assignment.feeName || "Fee"}</td><td className="px-3 py-3">{dueDateLabel(assignment.dueDate)}</td><td className="px-3 py-3">{cash(assignment.amountPaid)} / {cash(assignment.amountDue)}</td><td className="px-3 py-3"><Badge className={`border-0 capitalize ${statusTone(assignment.status)}`}>{assignment.status || "due"}</Badge></td></tr>)}</tbody></table></div>}
    </CardContent></Card>;
  }
  return <div className="space-y-5">
    <Card><CardHeader><CardTitle className="text-lg">Club payouts with Stripe</CardTitle><CardDescription>Payments go directly to the club’s Stripe account. The club pays Stripe processing fees; {productName} receives only the configured commission. Stripe collects the club’s bank details through secure onboarding.</CardDescription></CardHeader><CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        {payoutQuery.isLoading ? <p className="text-sm text-muted-foreground">Checking Stripe setup…</p> : payoutQuery.isError ? <p className="text-sm text-destructive">Could not load Stripe setup.</p> : <p className="text-sm"><span className="font-semibold">{payoutAccount?.reOnboardingRequired ? "New Stripe setup required" : payoutAccount?.ready ? "Payouts ready" : payoutAccount?.connected ? "Setup in progress" : "Not connected"}</span>{payoutAccount?.mode && <span className="ml-2 text-muted-foreground">· {payoutAccount.mode} mode</span>}</p>}
        {payoutAccount?.reOnboardingRequired
          ? <p className="mt-1 text-xs text-muted-foreground">The previous Stripe setup can’t use the club-paid fee model. Complete a new Stripe onboarding; past payments remain linked to the previous account.</p>
          : payoutAccount?.connected && !payoutAccount.ready
            ? <p className="mt-1 text-xs text-muted-foreground">Finish Stripe identity, payments and payout verification to accept fees.</p>
            : null}
      </div>
      <Button variant="outline" disabled={connectStripe.isPending} onClick={() => connectStripe.mutate()}>{connectStripe.isPending ? "Opening Stripe…" : payoutAccount?.ready ? "Manage Stripe account" : payoutAccount?.reOnboardingRequired ? "Set up new Stripe account" : payoutAccount?.connected ? "Continue Stripe setup" : "Connect Stripe"}</Button>
      {connectStripe.isError && <p role="alert" className="text-sm text-destructive">{connectStripe.error.message}</p>}
    </CardContent></Card>
    <div className="grid gap-4 xl:grid-cols-[.92fr_1.08fr]">
      <Card><CardHeader><CardTitle className="text-lg">New fee schedule</CardTitle><CardDescription>Set who pays, how often, and the amount in pounds.</CardDescription></CardHeader><CardContent><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); createPlan.mutate(e); }}>
        <div className="space-y-2"><Label htmlFor="plan-name">Schedule name</Label><Input id="plan-name" required value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Season contribution" /></div>
        <div className="space-y-2"><Label htmlFor="plan-description">Description</Label><Input id="plan-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this fee covers" /></div>
       <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="plan-audience">Audience</Label><select id="plan-audience" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={audience} onChange={(e) => { setAudience(e.target.value); if (e.target.value === "coach") { setTargetType("all"); setTargetIds([]); } }}><option value="parent">Parents</option><option value="coach">Coaches</option><option value="midweek">Midweek players</option><option value="custom">Custom player fee</option></select></div><div className="space-y-2"><Label htmlFor="plan-frequency">Frequency</Label><select id="plan-frequency" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={frequency} onChange={(e) => setFrequency(e.target.value)}><option value="once">One time</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom dates</option></select></div></div>
       <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="plan-amount">Amount (£)</Label><Input id="plan-amount" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="24.00" /></div><div className="space-y-2"><Label htmlFor="plan-target">Recipient scope</Label><select id="plan-target" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={targetType} disabled={audience === "coach"} onChange={(e) => { setTargetType(e.target.value); setTargetIds([]); }}><option value="all">All eligible members</option><option value="teams">Selected teams</option></select></div></div>
        <div className="space-y-2"><Label htmlFor="plan-dates">Due dates</Label><Input id="plan-dates" value={dueDates} onChange={(e) => setDueDates(e.target.value)} placeholder="YYYY-MM-DD, YYYY-MM-DD" /><p className="text-xs text-muted-foreground">Separate multiple dates with commas.</p></div>
        {targetType === "teams" && audience !== "coach" && <div className="space-y-2"><Label htmlFor="plan-target-ids">Teams to include</Label><select id="plan-target-ids" multiple className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={targetIds} onChange={(e) => setTargetIds(Array.from(e.target.selectedOptions, (option) => option.value))}>{teams.map((team) => <option key={team.id} value={String(team.id)}>{team.name} · {team.ageGroup}</option>)}</select>{teamsQuery.isError && <p role="alert" className="text-sm text-destructive">Teams could not be loaded.</p>}</div>}
        {createPlan.isError && <p role="alert" className="text-sm text-destructive">{createPlan.error.message}</p>}
        <Button className="w-full" type="submit" disabled={createPlan.isPending || !dueDates.trim() || (targetType === "teams" && targetIds.length === 0)}><Plus className="mr-2 h-4 w-4" />{createPlan.isPending ? "Saving schedule…" : "Create schedule"}</Button>
      </form></CardContent></Card>
      <Card><CardHeader><CardTitle className="text-lg">Active schedules</CardTitle><CardDescription>Fee plans for the selected club.</CardDescription></CardHeader><CardContent className="space-y-3">
         {plansQuery.isLoading ? <LoadingRows /> : plansQuery.isError ? <ErrorPanel retry={() => plansQuery.refetch()} /> : plans.length === 0 ? <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No schedules created yet. Add the first one using the form.</div> : plans.map((plan) => <div key={plan.id} className="rounded-xl border border-border p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">{plan.name}</h3><p className="text-sm text-muted-foreground">{plan.description || `${plan.frequency} · ${plan.audience}`}</p></div><div className="flex items-center gap-3"><p className="text-lg font-bold">{cash(plan.amount)}</p>{plan.active !== false && <Button size="sm" variant="outline" disabled={deactivate.isPending} onClick={() => { if (window.confirm("Deactivate this schedule and cancel its unpaid assignments? Paid or partially paid fees will not change.")) deactivate.mutate(plan.id); }}>Deactivate</Button>}</div></div><div className="mt-3 flex flex-wrap gap-2"><Badge variant="secondary" className="capitalize">{plan.audience}</Badge><Badge variant="outline">{plan.frequency}</Badge><Badge variant={plan.active === false ? "destructive" : "secondary"}>{plan.active === false ? "Inactive" : "Active"}</Badge></div></div>)}
         {deactivate.isError && <p role="alert" className="text-sm text-destructive">{deactivate.error.message}</p>}
      </CardContent></Card>
    </div>
    <Card><CardHeader><CardTitle className="text-lg">Individual fee status</CardTitle><CardDescription>Review balances and cancel an unpaid assignment when needed.</CardDescription></CardHeader><CardContent className="space-y-3">
      {overviewQuery.isLoading ? <LoadingRows /> : overviewQuery.isError ? <ErrorPanel retry={() => overviewQuery.refetch()} /> : overview.length === 0 ? <p className="rounded-lg border border-dashed p-7 text-center text-sm text-muted-foreground">Assignments will appear here once fees are allocated.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead><tr className="border-b text-xs uppercase tracking-wider text-muted-foreground"><th className="px-3 py-3">Member</th><th className="px-3 py-3">Fee</th><th className="px-3 py-3">Due</th><th className="px-3 py-3">Paid / due</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Action</th></tr></thead><tbody>{overview.map((assignment) => <tr className={`border-b last:border-0 ${assignment.id === highlightedAssignmentId ? "bg-primary/10" : ""}`} key={assignment.id} data-testid={`fee-assignment-${assignment.id}`}><td className="px-3 py-3 font-medium">{assignment.player?.name || [assignment.payer?.firstName, assignment.payer?.lastName].filter(Boolean).join(" ") || "Member"}</td><td className="px-3 py-3">{assignment.fee?.name || assignment.feeName || "Fee"}</td><td className="px-3 py-3">{dueDateLabel(assignment.dueDate)}</td><td className="px-3 py-3">{cash(assignment.amountPaid)} / {cash(assignment.amountDue)}</td><td className="px-3 py-3"><Badge className={`border-0 capitalize ${statusTone(assignment.status)}`}>{assignment.status || "due"}</Badge></td><td className="px-3 py-3">{canMutateFees ? <Button variant="outline" size="sm" disabled={cancel.isPending || ["paid", "cancelled", "canceled"].includes(assignment.status)} onClick={() => cancel.mutate(assignment)}>Cancel</Button> : <span className="text-xs text-muted-foreground">View only</span>}</td></tr>)}</tbody></table></div>}
      {cancel.isError && <p role="alert" className="text-sm text-destructive">{cancel.error.message}</p>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle className="text-lg">Refund requests</CardTitle><CardDescription>Review requests submitted by members.</CardDescription></CardHeader><CardContent className="space-y-3">
      {refundsQuery.isLoading ? <LoadingRows /> : refundsQuery.isError ? <ErrorPanel retry={() => refundsQuery.refetch()} /> : refundRequests.length === 0 ? <p className="rounded-lg border border-dashed p-7 text-center text-sm text-muted-foreground">No refund requests to review.</p> : refundRequests.map((refund) => <div key={refund.id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{cash(refund.amount)} refund request</p><Badge className={`border-0 capitalize ${statusTone(refund.status)}`}>{refund.status || "pending"}</Badge></div><p className="mt-1 text-sm text-muted-foreground">{refund.destinationLabel || "Test destination"} · Payment {refund.paymentId}</p>{refund.decisionNote && <p className="mt-1 text-sm">{refund.decisionNote}</p>}</div>{refund.status === "pending" && <div className="flex gap-2"><Button variant="outline" size="sm" disabled={reviewRefund.isPending} onClick={() => reviewRefund.mutate({ id: refund.id, decision: "reject" })}>Decline</Button><Button size="sm" disabled={reviewRefund.isPending} onClick={() => reviewRefund.mutate({ id: refund.id, decision: "issue" })}>Issue refund</Button></div>}</div>)}
      {reviewRefund.isError && <p role="alert" className="text-sm text-destructive">{reviewRefund.error.message}</p>}
    </CardContent></Card>
  </div>;
}

function Building2Notice() {
  return <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary"><Users className="h-5 w-5" /></div>;
}

export default function Fees() {
  const { user, isAdmin } = useAuth();
  const clubsQuery = useQuery<any>({ queryKey: ["/api/clubs"], enabled: isAdmin });
  const memberships = (user as any)?.clubMemberships ?? (user as any)?.memberships ?? [];
  const availableClubs = useMemo(() => {
    const fromMemberships = Array.isArray(memberships) ? memberships.map((membership: AnyRecord) => ({ id: membership.clubId ?? membership.id, name: membership.clubName ?? membership.name })).filter((club: AnyRecord) => club.id) : [];
    const fromClubs = listFrom(clubsQuery.data, ["clubs", "data"]);
    return fromMemberships.length ? fromMemberships : fromClubs;
  }, [memberships, clubsQuery.data]);
  const initialClubId = String((user as any)?.activeClubId ?? (user as any)?.clubId ?? availableClubs[0]?.id ?? "");
  const [clubId, setClubId] = useState(initialClubId);
  useEffect(() => {
    if (!clubId && availableClubs[0]?.id) setClubId(String(availableClubs[0].id));
  }, [clubId, availableClubs]);
  const search = useSearch();
  const feeParams = new URLSearchParams(search);
  const highlightedAssignmentId = feeParams.get("assignmentId") || "";
  const canManage = isAdmin || memberships.some((membership: AnyRecord) => Array.isArray(membership.roles) && membership.roles.includes("clubManager"));
  const isFinance = Boolean(user?.roles?.includes("finance"));
  const activate = useMutation({ mutationFn: (id: string) => apiRequest("POST", "/api/auth/active-club", { clubId: id }), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/auth/user-session"] }) });
  const isStaff = canManage || user?.roles?.includes("coach") || isFinance || user?.roles?.includes("secretary") || user?.roles?.includes("director");
  return <div className="page-enter space-y-7 pb-8" data-testid="fees-page">
    <div className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between"><div><p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Club finances</p><h1 className="text-3xl font-extrabold">Fees & balances</h1><p className="mt-1 text-muted-foreground">Clear schedules for the club. Clear next steps for every family.</p></div>
      {canManage && availableClubs.length > 0 && <div className="flex flex-col gap-2 sm:flex-row sm:items-end"><div className="space-y-1"><Label htmlFor="active-fee-club" className="text-xs">Active club</Label><select id="active-fee-club" className="h-10 min-w-52 rounded-md border border-input bg-background px-3 text-sm" value={clubId} onChange={(e) => { setClubId(e.target.value); activate.mutate(e.target.value); }}><option value="">Choose a club</option>{availableClubs.map((club: AnyRecord) => <option key={club.id} value={club.id}>{club.name || `Club ${club.id}`}</option>)}</select></div></div>}
    </div>
    {activate.isError && <p role="alert" className="text-sm text-destructive">{activate.error.message}</p>}
    <Tabs defaultValue={canManage || isFinance ? "club-tools" : "my-fees"} className="space-y-5">
      {isStaff && <TabsList className="h-auto flex-wrap justify-start gap-1 rounded-xl bg-secondary/70 p-1"><TabsTrigger value="club-tools" className="rounded-lg">Club fee controls</TabsTrigger></TabsList>}
      <TabsList className="h-auto flex-wrap justify-start gap-1 rounded-xl bg-secondary/70 p-1"><TabsTrigger value="my-fees" className="rounded-lg">My next fees</TabsTrigger></TabsList>
      {isStaff && <TabsContent value="club-tools"><ManagerFees clubId={clubId} highlightedAssignmentId={highlightedAssignmentId} canMutateFees={canManage} /></TabsContent>}
      <TabsContent value="my-fees"><MyFees /></TabsContent>
    </Tabs>
     <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0 text-primary" />Stripe handles payment details and club payout bank information. Development test simulations are labelled separately from real Stripe payments.</p>
  </div>;
}
