import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatPenceAsGbp } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function StripeKitForm({ payment, onComplete }: { payment: Record<string, any>; onComplete: () => void }) {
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
      <Button type="submit" disabled={!stripe || !elements || busy} data-testid="button-confirm-kit-stripe">
        {busy ? "Processing…" : "Pay securely"}
      </Button>
    </form>
  );
}

export default function KitCheckoutPanel({
  orderId,
  totalPence,
  onPaid,
}: {
  orderId: string;
  totalPence: number;
  onPaid: () => void;
}) {
  const paymentConfigQuery = useQuery<Record<string, any>>({ queryKey: ["/api/payments/config"] });
  const [stripePayment, setStripePayment] = useState<Record<string, any> | null>(null);
  const [message, setMessage] = useState("");
  const mockEnabled = import.meta.env.DEV && !import.meta.env.PROD;
  const paymentConfig = paymentConfigQuery.data;
  const stripePromise = useMemo(
    () => paymentConfig?.publishableKey
      ? loadStripe(paymentConfig.publishableKey, stripePayment?.stripeAccountId ? { stripeAccount: stripePayment.stripeAccountId } : undefined)
      : null,
    [paymentConfig?.publishableKey, stripePayment?.stripeAccountId],
  );

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/kit/orders"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/kit/orders", orderId] }),
    ]);
  };

  const stripeIntent = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/kit/orders/${orderId}/pay`, {});
      const data = await response.json();
      if (!response.ok || !data.paymentIntentClientSecret) throw new Error(data.error || "Stripe checkout could not be started.");
      return data;
    },
    onSuccess: (data) => setStripePayment(data),
  });

  const mockPay = useMutation({
    mutationFn: async (outcome: "success" | "failure") => {
      const response = await apiRequest("POST", `/api/kit/orders/${orderId}/mock-pay`, { outcome });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Test payment failed");
      return data;
    },
    onSuccess: async (_data, outcome) => {
      setMessage(outcome === "success" ? "Payment recorded. The order is now paid." : "The test payment failed. The order is still awaiting payment.");
      await invalidate();
      if (outcome === "success") onPaid();
    },
  });

  return (
    <Card data-testid="kit-checkout-panel">
      <CardHeader><CardTitle>Pay {formatPenceAsGbp(totalPence)}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {paymentConfig?.enabled && (
          <Button onClick={() => stripeIntent.mutate()} disabled={stripeIntent.isPending} data-testid="button-pay-kit-stripe">
            {stripeIntent.isPending ? "Opening…" : "Pay securely with Stripe"}
          </Button>
        )}
        {mockEnabled && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => mockPay.mutate("success")} disabled={mockPay.isPending} data-testid="button-pay-kit-mock">
              Pay order (test)
            </Button>
            <Button variant="outline" onClick={() => mockPay.mutate("failure")} disabled={mockPay.isPending} data-testid="button-fail-kit-mock">
              Simulate failed payment
            </Button>
          </div>
        )}
        {!paymentConfig?.enabled && !mockEnabled && (
          <p className="text-sm text-muted-foreground">{paymentConfig?.message || "Stripe checkout is not enabled in this environment."}</p>
        )}
        {(stripeIntent.isError || mockPay.isError) && (
          <p role="alert" className="text-sm text-destructive">
            {(stripeIntent.error || mockPay.error)?.message}
          </p>
        )}
        {message && <p className="text-sm" data-testid="kit-payment-message">{message}</p>}
        {stripePayment && stripePromise && (
          <Elements stripe={stripePromise} options={{ clientSecret: stripePayment.paymentIntentClientSecret, appearance: { theme: "stripe" } }}>
            <StripeKitForm
              payment={stripePayment}
              onComplete={async () => {
                setStripePayment(null);
                setMessage("Payment submitted. The order updates after the verified payment is recorded.");
                await invalidate();
                onPaid();
              }}
            />
          </Elements>
        )}
      </CardContent>
    </Card>
  );
}
