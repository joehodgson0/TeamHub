import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatPenceAsGbp } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { productName } from "@/brand/product";

type ScheduleItem = {
  id: string;
  description: string;
  amountPence: number;
  amountPaidPence?: number;
  dueDate: string;
  status: string;
  lastFailureMessage?: string | null;
};

type Subscription = {
  id: string;
  purchasedTitle: string;
  pendingBalancePence: number;
  schedule: ScheduleItem[];
};

function StripeMembershipForm({ payment, onComplete }: { payment: Record<string, any>; onComplete: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!stripe || !elements || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: `${window.location.origin}/payment-success?payment_id=${encodeURIComponent(payment.paymentId)}` },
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
      }
      onComplete();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Stripe could not confirm this payment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <PaymentElement options={{ layout: "tabs" }} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={!stripe || !elements || busy} data-testid="button-confirm-membership-stripe">
        {busy ? "Processing…" : "Pay securely"}
      </Button>
    </form>
  );
}

export default function MembershipCheckoutPanel({
  playerId,
  clubId,
  subscription,
}: {
  playerId: string;
  clubId?: string | null;
  subscription: Subscription;
}) {
  const paymentConfigQuery = useQuery<Record<string, any>>({ queryKey: ["/api/payments/config"] });
  const [stripePayment, setStripePayment] = useState<Record<string, any> | null>(null);
  const [saveCard, setSaveCard] = useState(false);
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState("");
  const mockEnabled = import.meta.env.DEV && !import.meta.env.PROD;
  const paymentConfig = paymentConfigQuery.data;
  const stripePromise = useMemo(
    () => paymentConfig?.publishableKey
      ? loadStripe(paymentConfig.publishableKey, stripePayment?.stripeAccountId ? { stripeAccount: stripePayment.stripeAccountId } : undefined)
      : null,
    [paymentConfig?.publishableKey, stripePayment?.stripeAccountId],
  );

  const activeSchedule = subscription.schedule.filter((item) => item.status !== "cancelled");
  const startDay = activeSchedule
    .map((item) => new Date(item.dueDate).toISOString().slice(0, 10))
    .sort()[0] || "";
  const firstInstalment = activeSchedule.filter((item) => new Date(item.dueDate).toISOString().slice(0, 10) === startDay);
  const firstOutstanding = firstInstalment.reduce((sum, item) => sum + Math.max(0, item.amountPence - (item.amountPaidPence || (item.status === "paid" ? item.amountPence : 0))), 0);
  const failed = subscription.schedule.find((item) => item.lastFailureMessage);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/memberships/mine"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/payments/history"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/registrations", playerId] }),
      queryClient.invalidateQueries({ queryKey: ["/api/registrations/mine"] }),
    ]);
  };

  const stripeIntent = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/membership-subscriptions/${subscription.id}/pay-first`, {
        saveForLater: saveCard,
        consentToFutureCharges: consent,
      });
      const data = await response.json();
      if (!response.ok || !data.paymentIntentClientSecret) throw new Error(data.error || "Stripe checkout could not be started.");
      return data;
    },
    onSuccess: (data) => setStripePayment(data),
  });

  const mockPay = useMutation({
    mutationFn: async (outcome: "success" | "failure") => {
      const response = await apiRequest("POST", `/api/membership-subscriptions/${subscription.id}/mock-pay`, { outcome });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Test payment failed");
      return data;
    },
    onSuccess: async (_data, outcome) => {
      setMessage(outcome === "success" ? "First instalment recorded." : "The test payment failed. The balance is still outstanding.");
      await invalidate();
    },
  });

  const saveCardSetup = useMutation({
    mutationFn: async () => {
      if (!clubId) throw new Error("Club is required to save a card.");
      if (!consent) throw new Error("Tick the consent box before saving a card.");
      const response = await apiRequest("POST", "/api/memberships/saved-card/setup", {
        clubId,
        consentToFutureCharges: true,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not start card setup.");
      return data;
    },
    onSuccess: () => setMessage("Card setup started. Complete the Stripe form, then future due instalments can be collected only with this consent."),
  });

  if (firstOutstanding <= 0) {
    return (
      <Card data-testid="membership-first-instalment-paid">
        <CardHeader><CardTitle>First instalment</CardTitle></CardHeader>
        <CardContent className="text-sm">The first membership payment is complete. Later instalments stay on the schedule until they are due.</CardContent>
      </Card>
    );
  }

  return (
    <Card data-testid="membership-checkout-panel">
      <CardHeader><CardTitle>Pay first instalment</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm">
          {subscription.purchasedTitle}: {formatPenceAsGbp(firstOutstanding)} due now, including any bolt-ons due on the start day.
        </p>
        {failed && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" data-testid="membership-payment-failure">
            A payment failed: {failed.lastFailureMessage}. The balance is still outstanding and the membership status has not changed.
          </p>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={saveCard} onChange={(event) => setSaveCard(event.target.checked)} data-testid="checkbox-save-membership-card" />
          Save this card on the club’s Stripe account
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} data-testid="checkbox-membership-card-consent" />
          I consent to {productName} collecting later due instalments from this saved card. No saved card will be charged without this consent.
        </label>
        {paymentConfig?.enabled && (
          <Button onClick={() => stripeIntent.mutate()} disabled={stripeIntent.isPending} data-testid="button-pay-membership-stripe">
            {stripeIntent.isPending ? "Opening…" : "Pay securely with Stripe"}
          </Button>
        )}
        {mockEnabled && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => mockPay.mutate("success")} disabled={mockPay.isPending} data-testid="button-pay-membership-mock">
              Pay first instalment (test)
            </Button>
            <Button variant="outline" onClick={() => mockPay.mutate("failure")} disabled={mockPay.isPending} data-testid="button-fail-membership-mock">
              Simulate failed payment
            </Button>
          </div>
        )}
        {paymentConfig?.enabled && clubId && (
          <Button variant="outline" onClick={() => saveCardSetup.mutate()} disabled={saveCardSetup.isPending || !consent}>
            Save card for later instalments
          </Button>
        )}
        {!paymentConfig?.enabled && (
          <p className="text-sm text-muted-foreground">{paymentConfig?.message || "Stripe checkout is not enabled in this environment."}</p>
        )}
        {(stripeIntent.isError || mockPay.isError || saveCardSetup.isError) && (
          <p role="alert" className="text-sm text-destructive">
            {(stripeIntent.error || mockPay.error || saveCardSetup.error)?.message}
          </p>
        )}
        {message && <p className="text-sm" data-testid="membership-payment-message">{message}</p>}
        {stripePayment && stripePromise && (
          <Elements stripe={stripePromise} options={{ clientSecret: stripePayment.paymentIntentClientSecret, appearance: { theme: "stripe" } }}>
            <StripeMembershipForm
              payment={stripePayment}
              onComplete={async () => {
                setStripePayment(null);
                setMessage("Payment submitted. Readiness updates after the verified payment is recorded.");
                await invalidate();
              }}
            />
          </Elements>
        )}
      </CardContent>
    </Card>
  );
}
