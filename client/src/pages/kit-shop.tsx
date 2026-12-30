import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatPenceAsGbp } from "@/lib/money";
import { formatPersonalisation } from "@shared/kit-shop-rules";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import KitCheckoutPanel from "@/components/kit/kit-checkout-panel";
import type { Player } from "@shared/schema";

type CatalogueItem = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  pricePence: number;
  fulfilmentMode: string;
  allowInitials: boolean;
  allowName: boolean;
  allowSquadNumber: boolean;
  variants: Array<{ id: string; sizeLabel: string; stockQuantity: number | null }>;
};

type Basket = {
  lines: Array<{
    id: string;
    itemName: string;
    sizeLabel: string;
    quantity: number;
    lineTotalPence: number;
    personalisation: { initials?: string | null; name?: string | null; squadNumber?: number | null };
  }>;
  totalPence: number;
};

type Order = {
  id: string;
  orderRef: string;
  playerName: string;
  displayStatus: string;
  totalPence: number;
  paymentStatus: string;
  lines: Array<{ itemName: string; sizeLabel: string; quantity: number; personalisation: { initials?: string | null; name?: string | null; squadNumber?: number | null } }>;
};

function statusLabel(status: string) {
  return status.replace(/_/g, " ");
}

export default function KitShopPage() {
  const { user } = useAuth();
  const playersQuery = useQuery<{ success: boolean; players: Player[] }>({
    queryKey: ["/api/players/parent", user?.id],
    enabled: Boolean(user?.id),
  });
  const players = playersQuery.data?.players || [];
  const [playerId, setPlayerId] = useState("");
  const selectedPlayerId = playerId || players[0]?.id || "";
  const [selectedItemId, setSelectedItemId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [initials, setInitials] = useState("");
  const [personalName, setPersonalName] = useState("");
  const [squadNumber, setSquadNumber] = useState("");
  const [useSquadNumber, setUseSquadNumber] = useState(true);
  const [error, setError] = useState("");
  const [pendingOrder, setPendingOrder] = useState<Order | null>(null);

  const catalogueQuery = useQuery<{ items: CatalogueItem[]; approvedSquadNumber: number | null; player: { name: string } }>({
    queryKey: ["/api/kit/catalogue", selectedPlayerId],
    enabled: Boolean(selectedPlayerId),
    queryFn: async () => {
      const response = await fetch(`/api/kit/catalogue?playerId=${encodeURIComponent(selectedPlayerId)}`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load the kit shop");
      return body;
    },
  });
  const basketQuery = useQuery<{ basket: Basket }>({
    queryKey: ["/api/kit/basket", selectedPlayerId],
    enabled: Boolean(selectedPlayerId),
    queryFn: async () => {
      const response = await fetch(`/api/kit/basket?playerId=${encodeURIComponent(selectedPlayerId)}`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load the basket");
      return body;
    },
  });
  const ordersQuery = useQuery<{ orders: Order[] }>({
    queryKey: ["/api/kit/orders"],
    queryFn: async () => {
      const response = await fetch("/api/kit/orders", { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load orders");
      return body;
    },
  });

  const items = catalogueQuery.data?.items || [];
  const selectedItem = items.find((item) => item.id === selectedItemId) || items[0];
  const approvedSquadNumber = catalogueQuery.data?.approvedSquadNumber ?? null;
  const basket = basketQuery.data?.basket;

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/kit/catalogue", selectedPlayerId] }),
      queryClient.invalidateQueries({ queryKey: ["/api/kit/basket", selectedPlayerId] }),
      queryClient.invalidateQueries({ queryKey: ["/api/kit/orders"] }),
    ]);
  };

  const addLine = useMutation({
    mutationFn: async () => {
      if (!selectedItem) throw new Error("Choose an item");
      const chosenVariant = variantId || selectedItem.variants[0]?.id;
      const response = await apiRequest("POST", "/api/kit/basket/lines", {
        playerId: selectedPlayerId,
        itemId: selectedItem.id,
        variantId: chosenVariant,
        quantity: 1,
        personalisation: {
          initials: selectedItem.allowInitials ? initials || undefined : undefined,
          name: selectedItem.allowName ? personalName || undefined : undefined,
          squadNumber: selectedItem.allowSquadNumber && useSquadNumber
            ? Number(squadNumber || approvedSquadNumber)
            : undefined,
        },
      });
      return response.json();
    },
    onSuccess: async () => {
      setError("");
      await refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  const checkout = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/kit/checkout", {
        playerId: selectedPlayerId,
        idempotencyKey: `kit-${selectedPlayerId}-${Date.now()}`,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Checkout failed");
      return body.order as Order;
    },
    onSuccess: async (order) => {
      setPendingOrder(order);
      setError("");
      await refresh();
    },
    onError: (err: Error) => setError(err.message),
  });

  const orders = useMemo(
    () => (ordersQuery.data?.orders || []).filter((order) => !selectedPlayerId || order.playerName),
    [ordersQuery.data?.orders, selectedPlayerId],
  );

  return (
    <div className="page-enter space-y-6 pb-8" data-testid="kit-shop-page">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Club shop</p>
        <h1 className="text-3xl font-extrabold">Kit shop</h1>
        <p className="mt-1 text-muted-foreground">Choose kit for a child, add size and personalisation, then pay.</p>
      </div>

      <Card>
        <CardContent className="grid gap-4 p-5 md:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="kit-child">Child</Label>
            <select
              id="kit-child"
              data-testid="select-kit-child"
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={selectedPlayerId}
              onChange={(event) => {
                setPlayerId(event.target.value);
                setPendingOrder(null);
              }}
            >
              {players.map((player) => (
                <option key={player.id} value={player.id}>{player.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Approved squad number</Label>
            <p className="flex h-10 items-center text-sm" data-testid="kit-approved-squad-number">
              {approvedSquadNumber != null ? `#${approvedSquadNumber}` : "No approved number yet"}
            </p>
          </div>
        </CardContent>
      </Card>

      <section className="grid gap-4 lg:grid-cols-2">
        {items.map((item) => (
          <Card key={item.id} data-testid={`kit-item-${item.id}`} className={selectedItem?.id === item.id ? "ring-2 ring-primary" : ""}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-3">
                <span>{item.name}</span>
                <span>{formatPenceAsGbp(item.pricePence)}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {item.imageUrl && <img src={item.imageUrl} alt={item.name} className="h-40 w-full rounded-md object-cover" />}
              <p className="text-sm text-muted-foreground">{item.description || "No description"}</p>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{item.fulfilmentMode.replace(/_/g, " ")}</p>
              <Button variant="outline" onClick={() => { setSelectedItemId(item.id); setVariantId(item.variants[0]?.id || ""); }} data-testid={`button-select-kit-${item.id}`}>
                Choose this item
              </Button>
            </CardContent>
          </Card>
        ))}
        {catalogueQuery.isSuccess && items.length === 0 && (
          <p className="text-sm text-muted-foreground">No active kit items are listed for this club yet.</p>
        )}
      </section>

      {selectedItem && (
        <Card data-testid="kit-item-options">
          <CardHeader><CardTitle>Size and personalisation for {selectedItem.name}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="kit-size">Size</Label>
              <select
                id="kit-size"
                data-testid="select-kit-size"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={variantId || selectedItem.variants[0]?.id || ""}
                onChange={(event) => setVariantId(event.target.value)}
              >
                {selectedItem.variants.map((variant) => (
                  <option key={variant.id} value={variant.id}>{variant.sizeLabel}</option>
                ))}
              </select>
            </div>
            {selectedItem.allowInitials && (
              <div className="space-y-1">
                <Label htmlFor="kit-initials">Initials</Label>
                <Input id="kit-initials" data-testid="input-kit-initials" value={initials} onChange={(event) => setInitials(event.target.value)} maxLength={4} />
              </div>
            )}
            {selectedItem.allowName && (
              <div className="space-y-1">
                <Label htmlFor="kit-name">Name</Label>
                <Input id="kit-name" data-testid="input-kit-name" value={personalName} onChange={(event) => setPersonalName(event.target.value)} maxLength={24} />
              </div>
            )}
            {selectedItem.allowSquadNumber && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={useSquadNumber} onChange={(event) => setUseSquadNumber(event.target.checked)} data-testid="checkbox-kit-squad-number" />
                  Print squad number
                </label>
                {useSquadNumber && (
                  <Input
                    data-testid="input-kit-squad-number"
                    value={squadNumber || (approvedSquadNumber != null ? String(approvedSquadNumber) : "")}
                    onChange={(event) => setSquadNumber(event.target.value)}
                    disabled={approvedSquadNumber == null}
                  />
                )}
              </div>
            )}
            <div className="md:col-span-2">
              <Button onClick={() => addLine.mutate()} disabled={addLine.isPending || !selectedPlayerId} data-testid="button-add-kit-basket">
                Add to basket
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card data-testid="kit-basket">
        <CardHeader><CardTitle>Basket</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(basket?.lines || []).length === 0 ? <p className="text-sm text-muted-foreground">The basket is empty.</p> : basket?.lines.map((line) => (
            <div key={line.id} className="flex items-center justify-between rounded-lg border p-3">
              <span>
                <span className="font-medium">{line.itemName}</span>
                <span className="block text-sm text-muted-foreground">{line.sizeLabel} · {formatPersonalisation(line.personalisation) || "No personalisation"}</span>
              </span>
              <span>{formatPenceAsGbp(line.lineTotalPence)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between">
            <span className="font-semibold">Total {formatPenceAsGbp(basket?.totalPence || 0)}</span>
            <Button onClick={() => checkout.mutate()} disabled={checkout.isPending || !(basket?.lines.length)} data-testid="button-kit-checkout">
              Check out
            </Button>
          </div>
        </CardContent>
      </Card>

      {pendingOrder && pendingOrder.paymentStatus === "pending_payment" && (
        <KitCheckoutPanel orderId={pendingOrder.id} totalPence={pendingOrder.totalPence} onPaid={() => { setPendingOrder(null); void refresh(); }} />
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <Card data-testid="kit-parent-orders">
        <CardHeader><CardTitle>Your orders</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {orders.length === 0 ? <p className="text-sm text-muted-foreground">No kit orders yet.</p> : orders.map((order) => (
            <div key={order.id} className="rounded-lg border p-3" data-testid={`kit-order-${order.id}`}>
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium">{order.orderRef} · {order.playerName}</span>
                <Badge>{statusLabel(order.displayStatus)}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {order.lines.map((line) => `${line.itemName} ${line.sizeLabel} ${formatPersonalisation(line.personalisation)}`).join(" · ")}
              </p>
              <p className="mt-1 text-sm">{formatPenceAsGbp(order.totalPence)}</p>
              {order.paymentStatus === "pending_payment" && (
                <Button className="mt-2" variant="outline" onClick={() => setPendingOrder(order)} data-testid={`button-pay-kit-order-${order.id}`}>
                  Pay this order
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
