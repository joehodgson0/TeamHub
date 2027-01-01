import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { formatPenceAsGbp } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Link } from "wouter";

type Benefit = { key: string; label: string };
type PackageOffer = {
  id: string;
  title: string;
  description: string | null;
  benefits: Benefit[];
  billingFrequency: string;
  recurringPricePence: number;
  initialFeePence: number;
};
type BoltOnOffer = {
  id: string;
  packageId: string | null;
  status: string;
  title: string;
  billingFrequency: string;
  pricePence: number;
};
type Preview = {
  initialPaymentPence: number;
  recurringPricePence: number;
  billingFrequency: string;
  pendingBalancePence: number;
  schedule: Array<{ kind: string; description: string; amountPence: number; dueDate: string }>;
};
type PaymentSummary = {
  source?: string;
  packageTitle?: string | null;
  pendingBalancePence?: number;
  schedule?: Array<{ id: string; description: string; amountPence: number; dueDate: string; status: string }>;
};

export default function MembershipReadinessPanel({
  playerId,
  payment,
}: {
  playerId: string;
  payment?: PaymentSummary;
}) {
  const { toast } = useToast();
  const [selectedPackageId, setSelectedPackageId] = useState("");
  const [selectedBoltOnIds, setSelectedBoltOnIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);

  const offersQuery = useQuery<{ success: boolean; offers: { packages: PackageOffer[]; boltOns: BoltOnOffer[] } }>({
    queryKey: ["/api/players", playerId, "membership-offers"],
    enabled: Boolean(playerId),
  });
  const dashboardQuery = useQuery<{ success: boolean; dashboard: { children: Array<{ playerId: string; subscription: { purchasedTitle: string; pendingBalancePence: number; schedule: PaymentSummary["schedule"] } | null }> } }>({
    queryKey: ["/api/memberships/mine"],
  });

  const packages = offersQuery.data?.offers.packages ?? [];
  const boltOns = offersQuery.data?.offers.boltOns ?? [];
  const selectedPackage = packages.find((pkg) => pkg.id === selectedPackageId) || null;
  const availableBoltOns = boltOns.filter((boltOn) => boltOn.status === "published" && (!boltOn.packageId || boltOn.packageId === selectedPackageId));
  const current = dashboardQuery.data?.dashboard.children.find((child) => child.playerId === playerId)?.subscription;
  const confirmedSchedule = current?.schedule ?? payment?.schedule ?? [];

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/memberships/mine"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/players", playerId, "membership-offers"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/registrations", playerId] }),
      queryClient.invalidateQueries({ queryKey: ["/api/registrations/mine"] }),
    ]);
  };

  const previewSelection = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/players/${playerId}/membership-preview`, {
        packageId: selectedPackageId,
        boltOnIds: selectedBoltOnIds,
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.preview as Preview;
    },
    onSuccess: (result) => setPreview(result),
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not preview package", description: error.message }),
  });

  const confirmSelection = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/players/${playerId}/membership-subscriptions`, {
        packageId: selectedPackageId,
        boltOnIds: selectedBoltOnIds,
      });
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Membership confirmed", description: "The payment schedule is now part of this registration." });
      setPreview(null);
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not confirm membership", description: error.message }),
  });

  return (
    <Card data-testid="registration-membership-panel">
      <CardHeader>
        <CardTitle>Membership package and payment schedule</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {current ? (
          <div className="space-y-2">
            <p className="font-medium">{current.purchasedTitle}</p>
            <p className="text-sm">Pending balance {formatPenceAsGbp(current.pendingBalancePence)}</p>
            <ul className="text-sm space-y-1" data-testid="registration-membership-schedule">
              {confirmedSchedule.map((item) => (
                <li key={item.id}>
                  {item.description}: {formatPenceAsGbp(item.amountPence)} due {new Date(item.dueDate).toLocaleDateString("en-GB")} · {item.status}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={`/memberships?playerId=${encodeURIComponent(playerId)}`}>Review membership</Link>
              </Button>
              <Button asChild size="sm">
                <a href="#registration-membership-payment">Pay first instalment</a>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {packages.length === 0 ? (
              <p className="text-sm text-muted-foreground">This club has not published membership packages yet. Legacy club fees still appear on Fees if assigned.</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {packages.map((pkg) => (
                  <div key={pkg.id} className="rounded-lg border p-4 space-y-2">
                    <p className="font-medium">{pkg.title}</p>
                    <p className="text-sm">{pkg.description}</p>
                    <p className="text-sm">
                      {formatPenceAsGbp(pkg.recurringPricePence)} / {pkg.billingFrequency.replace("_", " ")}
                      {pkg.initialFeePence > 0 ? ` · initial ${formatPenceAsGbp(pkg.initialFeePence)}` : ""}
                    </p>
                    <ul className="text-sm list-disc pl-5">
                      {pkg.benefits.map((benefit) => <li key={benefit.key}>{benefit.label}</li>)}
                    </ul>
                    <Button
                      variant={selectedPackageId === pkg.id ? "default" : "outline"}
                      size="sm"
                      onClick={() => {
                        setSelectedPackageId(pkg.id);
                        setSelectedBoltOnIds([]);
                        setPreview(null);
                      }}
                    >
                      {selectedPackageId === pkg.id ? "Selected" : "Select package"}
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {selectedPackage && (
              <div className="space-y-3">
                {availableBoltOns.map((boltOn) => (
                  <label key={boltOn.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={selectedBoltOnIds.includes(boltOn.id)}
                      onCheckedChange={(checked) => {
                        setSelectedBoltOnIds((currentIds) => checked
                          ? [...currentIds, boltOn.id]
                          : currentIds.filter((id) => id !== boltOn.id));
                        setPreview(null);
                      }}
                    />
                    {boltOn.title} · {formatPenceAsGbp(boltOn.pricePence)} / {boltOn.billingFrequency.replace("_", " ")}
                  </label>
                ))}
                <Button onClick={() => previewSelection.mutate()} disabled={!selectedPackageId || previewSelection.isPending}>
                  Preview full payment schedule
                </Button>
              </div>
            )}

            {preview && (
              <div className="rounded-md border p-4 space-y-2" data-testid="registration-membership-preview">
                <p>Initial payment: {formatPenceAsGbp(preview.initialPaymentPence)}</p>
                <p>Recurring: {formatPenceAsGbp(preview.recurringPricePence)} / {preview.billingFrequency.replace("_", " ")}</p>
                <p>Pending balance if confirmed: {formatPenceAsGbp(preview.pendingBalancePence)}</p>
                <ul className="text-sm space-y-1">
                  {preview.schedule.map((item, index) => (
                    <li key={`${item.description}-${index}`}>
                      {item.description}: {formatPenceAsGbp(item.amountPence)} due {new Date(item.dueDate).toLocaleDateString("en-GB")}
                    </li>
                  ))}
                </ul>
                <Button onClick={() => confirmSelection.mutate()} disabled={confirmSelection.isPending}>
                  Confirm membership
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
