import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowDownLeft, ArrowUpRight, ReceiptText, RotateCw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { productName } from "@/brand/product";

type Row = Record<string, any>;
const rows = (value: any, keys: string[]): Row[] => {
  if (Array.isArray(value)) return value;
  for (const key of keys) if (Array.isArray(value?.[key])) return value[key];
  return [];
};
const pound = (amount: number) => `£${((Number(amount) || 0) / 100).toFixed(2)}`;
const badgeClass = (status?: string) => ["completed", "succeeded", "approved", "refunded"].includes(status || "") ? "bg-primary/10 text-primary border-0" : ["failed", "rejected"].includes(status || "") ? "bg-destructive/10 text-destructive border-0" : "bg-amber-100 text-amber-800 border-0";

export default function Payments() {
  const paymentQuery = useQuery({ queryKey: ["/api/payments/history"], refetchOnMount: true });
  const mockStatusQuery = useQuery({ queryKey: ["/api/payments/mock-methods"] });
  const refundQuery = useQuery({ queryKey: ["/api/payments/refund-requests/mine"], refetchOnMount: true });
  const { hasRole } = useAuth();
  const isCoach = hasRole("coach");
  const payments = rows(paymentQuery.data, ["payments", "paymentHistory"]);
  const refunds = rows(refundQuery.data, ["refundRequests", "refunds", "items"]);
  const mockEnabled = (mockStatusQuery.data as Row | undefined)?.enabled !== false;
  const [refundAmounts, setRefundAmounts] = useState<Record<string, string>>({});
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  const refundMutation = useMutation({
    mutationFn: async (payment: Row) => {
      const amount = Math.round(Number(refundAmounts[String(payment.id)]) * 100);
      const response = await apiRequest("POST", "/api/payments/refund-requests", {
        paymentId: payment.id,
        amount,
        destinationLabel: destinations[String(payment.id)]?.trim() || "Original payment method",
      });
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/payments/refund-requests/mine"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/fees/mine"] });
    },
  });
  const paidTransactions = payments.filter((payment) => ["completed", "succeeded", "paid", "partially_refunded", "refunded"].includes(payment.status));
  const balance = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

  return <div className="page-enter space-y-7 pb-8" data-testid="payments-page">
    <div className="border-b border-border pb-6"><p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Payment ledger</p><h1 className="text-3xl font-extrabold">Payments & refunds</h1><p className="mt-1 text-muted-foreground">A clear record of fee payments and refund decisions.</p></div>
    <div className="grid gap-3 sm:grid-cols-3">
      <Card><CardContent className="flex items-center gap-3 p-4"><span className="rounded-lg bg-primary/10 p-2 text-primary"><ArrowUpRight className="h-5 w-5" /></span><div><p className="text-xs text-muted-foreground">Successful payments</p><p className="text-xl font-bold">{paidTransactions.length}</p></div></CardContent></Card>
      <Card><CardContent className="flex items-center gap-3 p-4"><span className="rounded-lg bg-secondary p-2"><ReceiptText className="h-5 w-5" /></span><div><p className="text-xs text-muted-foreground">Recorded transactions</p><p className="text-xl font-bold">{payments.length}</p></div></CardContent></Card>
      <Card><CardContent className="flex items-center gap-3 p-4"><span className="rounded-lg bg-amber-100 p-2 text-amber-800"><ArrowDownLeft className="h-5 w-5" /></span><div><p className="text-xs text-muted-foreground">Refund requests</p><p className="text-xl font-bold">{refunds.length}</p></div></CardContent></Card>
    </div>
    <Tabs defaultValue="history" className="space-y-4">
      <TabsList className="h-auto flex-wrap rounded-xl bg-secondary/70 p-1"><TabsTrigger value="history" className="rounded-lg">Payment history</TabsTrigger><TabsTrigger value="refunds" className="rounded-lg">Refund requests</TabsTrigger></TabsList>
       <TabsContent value="history"><Card><CardHeader><CardTitle className="text-lg">Transaction history</CardTitle><CardDescription>{paymentQuery.isSuccess ? `${payments.length} recorded payment${payments.length === 1 ? "" : "s"} · ${pound(balance)} total transaction value` : "Payment records connected to your club fees and memberships."}</CardDescription></CardHeader><CardContent className="space-y-3">
         {paymentQuery.isLoading ? <div className="space-y-3" aria-label="Loading payments"><div className="h-16 animate-pulse rounded-lg bg-muted" /><div className="h-16 animate-pulse rounded-lg bg-muted" /><div className="h-16 animate-pulse rounded-lg bg-muted" /></div> : paymentQuery.isError ? <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-destructive/5 p-4 text-sm"><span className="text-destructive">Payment history could not be loaded.</span><Button variant="outline" size="sm" onClick={() => paymentQuery.refetch()}><RotateCw className="mr-2 h-4 w-4" />Retry</Button></div> : payments.length === 0 ? <div className="rounded-xl border border-dashed p-10 text-center"><ReceiptText className="mx-auto mb-3 h-8 w-8 text-primary" /><p className="font-semibold">No payment history</p><p className="mt-1 text-sm text-muted-foreground">Completed and failed test transactions will appear here.</p></div> : payments.map((payment) => {
          const unrefunded = Math.max(0, Number(payment.amount || 0) - Number(payment.refundedAmount || 0));
          const refundable = ["completed", "succeeded", "paid", "partially_refunded"].includes(payment.status) && unrefunded > 0;
          return <div key={payment.id} className="rounded-xl border border-border p-4"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{payment.fee?.name || payment.feeName || payment.packageTitle || payment.description || "Club fee payment"}</h3><Badge className={`capitalize ${badgeClass(payment.status)}`}>{payment.status || "recorded"}</Badge></div><p className="mt-1 text-sm text-muted-foreground">{payment.playerName ? `${payment.playerName} · ` : ""}{payment.clubName ? `${payment.clubName} · ` : ""}{payment.createdAt ? new Date(payment.createdAt).toLocaleString("en-GB") : `Payment ${payment.id}`}{payment.commissionBps != null ? ` · Commission ${(Number(payment.commissionBps) / 100).toFixed(2)}%` : ""}</p><p className="mt-2 text-xs text-muted-foreground">{productName} fee {pound(payment.platformFeeAmount)} · Club amount before Stripe fees {pound(payment.clubNetAmount)}{payment.chargeType === "direct" ? ` · Stripe fee ${Number(payment.stripeProcessingFeeAmount) > 0 ? pound(payment.stripeProcessingFeeAmount) : "settling"}` : ""}</p></div><p className="text-xl font-bold">{pound(payment.amount)}</p></div>
             {refundable && isCoach && (mockEnabled ? <details className="mt-4 border-t border-border pt-3"><summary className="cursor-pointer text-sm font-semibold text-primary">Request a refund</summary><div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"><div className="space-y-1"><Label htmlFor={`refund-amount-${payment.id}`} className="text-xs">Amount (£), up to {pound(unrefunded)}</Label><Input id={`refund-amount-${payment.id}`} type="number" min="0.01" max={(unrefunded / 100).toFixed(2)} step="0.01" value={refundAmounts[String(payment.id)] ?? (unrefunded / 100).toFixed(2)} onChange={(e) => setRefundAmounts((prev) => ({ ...prev, [String(payment.id)]: e.target.value }))} /></div><div className="space-y-1"><Label htmlFor={`refund-destination-${payment.id}`} className="text-xs">Destination label</Label><Input id={`refund-destination-${payment.id}`} value={destinations[String(payment.id)] ?? "Original payment method"} onChange={(e) => setDestinations((prev) => ({ ...prev, [String(payment.id)]: e.target.value }))} maxLength={80} /></div><Button size="sm" disabled={refundMutation.isPending || !(Number(refundAmounts[String(payment.id)] ?? (unrefunded / 100).toFixed(2)) > 0) || Number(refundAmounts[String(payment.id)] ?? (unrefunded / 100).toFixed(2)) * 100 > unrefunded} onClick={() => refundMutation.mutate(payment)}>Submit request</Button></div></details> : <p className="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">Refund requests are unavailable in this environment.</p>)}
          </div>;
        })}
        {refundMutation.isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{refundMutation.error.message}</p>}
      </CardContent></Card></TabsContent>
      <TabsContent value="refunds"><Card><CardHeader><CardTitle className="text-lg">Refund requests</CardTitle><CardDescription>Requests are reviewed by your club manager.</CardDescription></CardHeader><CardContent className="space-y-3">
        {refundQuery.isLoading ? <div className="h-28 animate-pulse rounded-lg bg-muted" /> : refundQuery.isError ? <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-destructive/5 p-4 text-sm"><span className="text-destructive">Refund requests could not be loaded.</span><Button size="sm" variant="outline" onClick={() => refundQuery.refetch()}>Retry</Button></div> : refunds.length === 0 ? <div className="rounded-xl border border-dashed p-10 text-center"><ArrowDownLeft className="mx-auto mb-3 h-8 w-8 text-primary" /><p className="font-semibold">No refund requests yet</p><p className="mt-1 text-sm text-muted-foreground">If a payment is eligible, start a request from its history entry.</p></div> : refunds.map((refund) => <div key={refund.id} className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{pound(refund.amount)} refund</h3><Badge className={`capitalize ${badgeClass(refund.status)}`}>{refund.status || "pending"}</Badge></div><p className="mt-1 text-sm text-muted-foreground">Payment {refund.paymentId} · {refund.destinationLabel || "Destination not specified"}</p>{refund.decisionNote && <p className="mt-1 text-sm">{refund.decisionNote}</p>}</div><p className="text-xs text-muted-foreground">{refund.createdAt ? new Date(refund.createdAt).toLocaleDateString("en-GB") : ""}</p></div>)}
      </CardContent></Card></TabsContent>
    </Tabs>
    <p className="text-xs text-muted-foreground">{productName}&apos;s payment and refund flows in this environment are simulated for development and testing only.</p>
  </div>;
}
