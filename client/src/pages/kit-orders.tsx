import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatPenceAsGbp } from "@/lib/money";
import { formatPersonalisation } from "@shared/kit-shop-rules";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";

type Order = {
  id: string;
  orderRef: string;
  playerName: string;
  teamName: string;
  displayStatus: string;
  paymentStatus: string;
  fulfilmentStatus: string;
  totalPence: number;
  lines: Array<{ itemName: string; sizeLabel: string; quantity: number; personalisation: { initials?: string | null; name?: string | null; squadNumber?: number | null } }>;
};

const STATUS_FILTERS = ["", "pending_payment", "paid", "sent_to_supplier", "ready_for_collection", "dispatched", "completed", "cancelled", "refunded"];

export default function KitOrdersPage() {
  const { user } = useAuth();
  const clubId = user?.activeClubId || user?.clubId || "";
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const ordersQuery = useQuery<{ orders: Order[] }>({
    queryKey: ["/api/kit/staff/orders", clubId, status],
    enabled: Boolean(clubId),
    queryFn: async () => {
      const params = new URLSearchParams({ clubId });
      if (status) params.set("status", status);
      const response = await fetch(`/api/kit/staff/orders?${params.toString()}`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load kit orders");
      return body;
    },
  });

  const updateFulfilment = useMutation({
    mutationFn: async ({ orderId, fulfilmentStatus }: { orderId: string; fulfilmentStatus: string }) => {
      const response = await apiRequest("POST", `/api/kit/staff/orders/${orderId}/fulfilment`, { fulfilmentStatus });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update the order");
    },
    onSuccess: async () => {
      setError("");
      await queryClient.invalidateQueries({ queryKey: ["/api/kit/staff/orders", clubId, status] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const exportCsv = async () => {
    setError("");
    const response = await fetch(`/api/kit/staff/supplier-export?clubId=${encodeURIComponent(clubId)}`, { credentials: "include" });
    if (!response.ok) {
      const body = await response.json().catch(() => ({ error: "Export failed" }));
      setError(body.error || "Export failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "kit-supplier.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const orders = useMemo(() => ordersQuery.data?.orders || [], [ordersQuery.data?.orders]);

  return (
    <div className="page-enter space-y-6 pb-8" data-testid="kit-orders-page">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Fulfilment</p>
          <h1 className="text-3xl font-extrabold">Kit orders</h1>
          <p className="mt-1 text-muted-foreground">Filter club orders and export the supplier CSV.</p>
        </div>
        <Button onClick={() => void exportCsv()} data-testid="button-export-kit-supplier">Export supplier CSV</Button>
      </div>

      <Card>
        <CardContent className="p-5">
          <Label htmlFor="kit-order-status">Status</Label>
          <select
            id="kit-order-status"
            data-testid="filter-kit-order-status"
            className="mt-1 h-10 w-full max-w-sm rounded-md border border-input bg-background px-3 text-sm"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            {STATUS_FILTERS.map((value) => (
              <option key={value || "all"} value={value}>{value ? value.replace(/_/g, " ") : "All statuses"}</option>
            ))}
          </select>
        </CardContent>
      </Card>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <section className="space-y-3" data-testid="kit-staff-orders">
        {orders.length === 0 ? <p className="text-sm text-muted-foreground">No kit orders match this filter.</p> : orders.map((order) => (
          <Card key={order.id} data-testid={`staff-kit-order-${order.id}`}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-3 text-lg">
                <span>{order.orderRef} · {order.playerName}</span>
                <Badge>{order.displayStatus.replace(/_/g, " ")}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">{order.teamName} · {formatPenceAsGbp(order.totalPence)}</p>
              {order.lines.map((line, index) => (
                <p key={`${order.id}-${index}`} className="text-sm">
                  {line.quantity} × {line.itemName} · {line.sizeLabel} · {formatPersonalisation(line.personalisation) || "No personalisation"}
                </p>
              ))}
              <div className="flex flex-wrap gap-2">
                {order.paymentStatus === "paid" && order.fulfilmentStatus === "awaiting_fulfilment" && (
                  <Button size="sm" onClick={() => updateFulfilment.mutate({ orderId: order.id, fulfilmentStatus: "sent_to_supplier" })} data-testid={`button-kit-sent-${order.id}`}>
                    Mark sent to supplier
                  </Button>
                )}
                {order.fulfilmentStatus === "sent_to_supplier" && (
                  <>
                    <Button size="sm" onClick={() => updateFulfilment.mutate({ orderId: order.id, fulfilmentStatus: "ready_for_collection" })}>Ready for collection</Button>
                    <Button size="sm" variant="outline" onClick={() => updateFulfilment.mutate({ orderId: order.id, fulfilmentStatus: "dispatched" })}>Dispatched</Button>
                  </>
                )}
                {(order.fulfilmentStatus === "ready_for_collection" || order.fulfilmentStatus === "dispatched") && (
                  <Button size="sm" onClick={() => updateFulfilment.mutate({ orderId: order.id, fulfilmentStatus: "completed" })}>Mark completed</Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}
