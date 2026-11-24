import { useEffect } from "react";
import { useLocation, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { CheckCircle2, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

export default function PaymentSuccess() {
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const queryClient = useQueryClient();

  // Parse query params
  const params = new URLSearchParams(searchString);
  const sessionId = params.get("session_id");
  const paymentId = params.get("payment_id");
  const paymentIntentId = params.get("payment_intent");
  const confirmation = useQuery({
    queryKey: ["/api/payments/confirm", sessionId, paymentId, paymentIntentId],
    enabled: Boolean(sessionId || (paymentId && paymentIntentId)),
    retry: 2,
    queryFn: async () => {
      const response = sessionId
        ? await apiRequest("POST", "/api/payments/confirm-checkout", { sessionId })
        : await apiRequest("POST", "/api/payments/confirm-intent", { paymentId, paymentIntentId });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Payment confirmation is pending.");
      return result;
    },
  });

  // Invalidate payment-related queries to refresh data
  useEffect(() => {
    if (!confirmation.isSuccess) return;
    queryClient.invalidateQueries({ queryKey: ["/api/payments/outstanding"] });
    queryClient.invalidateQueries({ queryKey: ["/api/payments/history"] });
    queryClient.invalidateQueries({ queryKey: ["/api/fees/mine"] });
    queryClient.invalidateQueries({ queryKey: ["/api/fees"] });
  }, [queryClient, confirmation.isSuccess]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 w-16 h-16 rounded-full bg-green-100 flex items-center justify-center">
            <CheckCircle2 className="h-10 w-10 text-green-600" />
          </div>
          <CardTitle className="text-2xl">{confirmation.isSuccess ? "Payment Successful!" : confirmation.isError ? "Payment not confirmed" : "Confirming your payment"}</CardTitle>
          <CardDescription>
            {confirmation.isSuccess
              ? "Thank you for your payment. Stripe will send your receipt."
              : confirmation.isError
                ? "Stripe has not confirmed the payment. Check your fees before trying again."
                : "Stripe is checking the payment status. This page will update when it is confirmed."}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-center space-y-4">
          {confirmation.isError && <p role="alert" className="text-sm text-destructive">{confirmation.error.message}</p>}
          {!sessionId && !paymentIntentId && <p className="text-sm text-muted-foreground">No payment reference was returned.</p>}
          {(sessionId || paymentIntentId) && (
            <p className="text-xs text-muted-foreground font-mono">
              Reference: {(sessionId || paymentIntentId || "").slice(0, 20)}...
            </p>
          )}
        </CardContent>
        <CardFooter className="flex flex-col gap-2">
          <Button 
            className="w-full" 
            onClick={() => setLocation("/payments")}
            disabled={!confirmation.isSuccess}
          >
            View Payment History
            <ArrowRight className="h-4 w-4 ml-2" />
          </Button>
          <Button 
            variant="outline" 
            className="w-full" 
            onClick={() => setLocation("/dashboard")}
          >
            Return to Dashboard
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
