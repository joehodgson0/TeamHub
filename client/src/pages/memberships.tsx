import { FormEvent, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { formatPenceAsGbp, poundsInputToPence } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import MembershipCheckoutPanel from "@/components/memberships/membership-checkout-panel";

type Benefit = { key: string; label: string };
type PackageOffer = {
  id: string;
  clubId: string;
  programme: string | null;
  status: string;
  currentVersion: number;
  title: string;
  description: string | null;
  benefits: Benefit[];
  billingFrequency: "monthly" | "termly" | "annual" | "one_off";
  recurringPricePence: number;
  initialFeePence: number;
  noticePeriodDays: number;
  allowPause: boolean;
  allowCancel: boolean;
  allowChange: boolean;
};
type BoltOnOffer = {
  id: string;
  packageId: string | null;
  status: string;
  title: string;
  description: string | null;
  entitlementKeys: string[];
  billingFrequency: string;
  pricePence: number;
};
type Player = { id: string; name: string; teamId: string };
type Preview = {
  initialPaymentPence: number;
  recurringPricePence: number;
  billingFrequency: string;
  pendingBalancePence: number;
  schedule: Array<{ kind: string; description: string; amountPence: number; dueDate: string }>;
};
type DashboardChild = {
  playerId: string;
  playerName: string;
  entitlements: string[];
  subscription: {
    id: string;
    purchasedTitle: string;
    purchasedRecurringPricePence: number;
    purchasedBillingFrequency: string;
    status: string;
    pendingBalancePence: number;
    purchasedAllowPause: boolean;
    purchasedAllowCancel: boolean;
    purchasedAllowChange: boolean;
    boltOns: Array<{ purchasedTitle: string; purchasedPricePence: number }>;
    schedule: Array<{ id: string; description: string; amountPence: number; amountPaidPence?: number; dueDate: string; status: string; lastFailureMessage?: string | null }>;
  } | null;
  clubId?: string | null;
  activeBenefits?: Array<{ key: string; label: string }>;
};

const emptyPackageForm = {
  title: "",
  description: "",
  programme: "",
  benefits: [
    { key: "squad_training", label: "Squad training" },
    { key: "match_kit", label: "Match kit" },
  ] as Benefit[],
  billingFrequency: "monthly" as PackageOffer["billingFrequency"],
  recurringPrice: "30.00",
  initialFee: "50.00",
  noticePeriodDays: "30",
  allowPause: true,
  allowCancel: true,
  allowChange: true,
};

export default function MembershipsPage() {
  const { user, hasRole, isClubManager, isAdmin } = useAuth();
  const { toast } = useToast();
  const clubId = user?.activeClubId || user?.clubId || "";
  const canManage = isClubManager || isAdmin;
  const isParent = hasRole("parent");

  const [packageForm, setPackageForm] = useState(emptyPackageForm);
  const [editingPackageId, setEditingPackageId] = useState<string | null>(null);
  const [boltOnTitle, setBoltOnTitle] = useState("");
  const [boltOnPrice, setBoltOnPrice] = useState("8.00");
  const [boltOnKey, setBoltOnKey] = useState("video_analysis");
  const [boltOnPackageId, setBoltOnPackageId] = useState("");
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [selectedPackageId, setSelectedPackageId] = useState("");
  const [selectedBoltOnIds, setSelectedBoltOnIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const search = useSearch();
  const requestedPlayerId = new URLSearchParams(search).get("playerId") || "";

  const packagesQuery = useQuery<{ success: boolean; packages: PackageOffer[] }>({
    queryKey: ["/api/clubs", clubId, "membership-packages"],
    enabled: Boolean(clubId && (canManage || isParent)),
  });
  const boltOnsQuery = useQuery<{ success: boolean; boltOns: BoltOnOffer[] }>({
    queryKey: ["/api/clubs", clubId, "membership-bolt-ons"],
    enabled: Boolean(clubId && (canManage || isParent)),
  });
  const subscriptionsQuery = useQuery<{ success: boolean; subscriptions: Array<{ id: string; playerId: string; playerName?: string; purchasedTitle: string; status: string; purchasedRecurringPricePence: number }> }>({
    queryKey: ["/api/clubs", clubId, "membership-subscriptions"],
    enabled: Boolean(clubId && canManage),
  });
  const playersQuery = useQuery<{ success: boolean; players: Player[] }>({
    queryKey: ["/api/players/parent", user?.id],
    enabled: Boolean(user?.id && isParent),
  });
  const dashboardQuery = useQuery<{ success: boolean; dashboard: { children: DashboardChild[] } }>({
    queryKey: ["/api/memberships/mine"],
    enabled: isParent,
  });

  const players = playersQuery.data?.players ?? [];
  const playerId = selectedPlayerId || requestedPlayerId || players[0]?.id || "";
  const offersQuery = useQuery<{ success: boolean; offers: { packages: PackageOffer[]; boltOns: BoltOnOffer[] } }>({
    queryKey: ["/api/players", playerId, "membership-offers"],
    enabled: Boolean(playerId && isParent),
  });

  const packages = canManage ? (packagesQuery.data?.packages ?? []) : (offersQuery.data?.offers.packages ?? []);
  const boltOns = canManage ? (boltOnsQuery.data?.boltOns ?? []) : (offersQuery.data?.offers.boltOns ?? []);
  const selectedPackage = packages.find((pkg) => pkg.id === selectedPackageId) || null;
  const availableBoltOns = boltOns.filter((boltOn) => boltOn.status === "published" && (!boltOn.packageId || boltOn.packageId === selectedPackageId));
  const dashboardChildren = dashboardQuery.data?.dashboard.children ?? [];
  const selectedDashboardChild = dashboardChildren.find((child) => child.playerId === playerId);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "membership-packages"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "membership-bolt-ons"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "membership-subscriptions"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/memberships/mine"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/players", playerId, "membership-offers"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/players", playerId, "entitlements"] }),
    ]);
  };

  const packagePayload = () => {
    const recurringPricePence = poundsInputToPence(packageForm.recurringPrice);
    const initialFeePence = poundsInputToPence(packageForm.initialFee);
    if (!Number.isInteger(recurringPricePence) || recurringPricePence <= 0) {
      throw new Error("Enter the recurring price in pounds and pence, for example 30.00");
    }
    if (!Number.isInteger(initialFeePence) || initialFeePence < 0) {
      throw new Error("Enter the initial fee in pounds and pence, for example 50.00");
    }
    return {
      title: packageForm.title,
      description: packageForm.description || null,
      programme: packageForm.programme || null,
      benefits: packageForm.benefits.filter((benefit) => benefit.key.trim() && benefit.label.trim()),
      billingFrequency: packageForm.billingFrequency,
      recurringPricePence,
      initialFeePence,
      noticePeriodDays: Number(packageForm.noticePeriodDays || 30),
      allowPause: packageForm.allowPause,
      allowCancel: packageForm.allowCancel,
      allowChange: packageForm.allowChange,
    };
  };

  const savePackage = useMutation({
    mutationFn: async () => {
      const payload = packagePayload();
      if (editingPackageId) {
        const response = await apiRequest("PUT", `/api/membership-packages/${editingPackageId}`, payload);
        return response.json();
      }
      const response = await apiRequest("POST", `/api/clubs/${clubId}/membership-packages`, payload);
      return response.json();
    },
    onSuccess: async (result) => {
      toast({ title: editingPackageId ? "Package updated" : "Package created", description: "A new package version was saved." });
      setEditingPackageId(result.package?.id ?? editingPackageId);
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not save package", description: error.message }),
  });

  const publishPackage = useMutation({
    mutationFn: async (packageId: string) => {
      const response = await apiRequest("POST", `/api/membership-packages/${packageId}/publish`, {});
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Package published" });
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not publish package", description: error.message }),
  });

  const archivePackage = useMutation({
    mutationFn: async (packageId: string) => {
      const response = await apiRequest("POST", `/api/membership-packages/${packageId}/archive`, {});
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Package archived" });
      await invalidate();
    },
  });

  const createBoltOn = useMutation({
    mutationFn: async () => {
      const pricePence = poundsInputToPence(boltOnPrice);
      if (!Number.isInteger(pricePence) || pricePence <= 0) throw new Error("Enter a bolt-on price such as 8.00");
      const response = await apiRequest("POST", `/api/clubs/${clubId}/membership-bolt-ons`, {
        packageId: boltOnPackageId || editingPackageId || null,
        title: boltOnTitle,
        description: boltOnTitle,
        entitlementKeys: [boltOnKey],
        benefits: [{ key: boltOnKey, label: boltOnTitle }],
        billingFrequency: "monthly",
        pricePence,
      });
      const created = await response.json();
      if (!created.success) throw new Error(created.error);
      await apiRequest("POST", `/api/membership-bolt-ons/${created.boltOn.id}/publish`, {});
      return created;
    },
    onSuccess: async () => {
      toast({ title: "Bolt-on published" });
      setBoltOnTitle("");
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not save bolt-on", description: error.message }),
  });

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
      const current = selectedDashboardChild?.subscription;
      if (current && current.purchasedAllowChange) {
        const response = await apiRequest("POST", `/api/membership-subscriptions/${current.id}/change`, {
          packageId: selectedPackageId,
          boltOnIds: selectedBoltOnIds,
        });
        return response.json();
      }
      const response = await apiRequest("POST", `/api/players/${playerId}/membership-subscriptions`, {
        packageId: selectedPackageId,
        boltOnIds: selectedBoltOnIds,
      });
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Membership confirmed", description: "The purchased terms and pending payment schedule are saved." });
      setPreview(null);
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not confirm membership", description: error.message }),
  });

  const lifecycle = useMutation({
    mutationFn: async (path: string) => {
      const response = await apiRequest("POST", path, {});
      return response.json();
    },
    onSuccess: async () => {
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not update membership", description: error.message }),
  });

  const staffPackages = packagesQuery.data?.packages ?? [];
  const publishedCount = useMemo(() => staffPackages.filter((pkg) => pkg.status === "published").length, [staffPackages]);

  const startEdit = (pkg: PackageOffer) => {
    setEditingPackageId(pkg.id);
    setPackageForm({
      title: pkg.title,
      description: pkg.description || "",
      programme: pkg.programme || "",
      benefits: pkg.benefits.length ? pkg.benefits : [{ key: "", label: "" }],
      billingFrequency: pkg.billingFrequency,
      recurringPrice: `${Math.trunc(pkg.recurringPricePence / 100)}.${String(pkg.recurringPricePence % 100).padStart(2, "0")}`,
      initialFee: `${Math.trunc(pkg.initialFeePence / 100)}.${String(pkg.initialFeePence % 100).padStart(2, "0")}`,
      noticePeriodDays: String(pkg.noticePeriodDays),
      allowPause: pkg.allowPause,
      allowCancel: pkg.allowCancel,
      allowChange: pkg.allowChange,
    });
    setBoltOnPackageId(pkg.id);
  };

  if (!clubId && !isParent) return <p>Join a club to manage memberships.</p>;

  return (
    <div className="space-y-6" data-testid="memberships-page">
      <div>
        <h1 className="text-2xl font-bold" data-testid="heading-memberships">Memberships</h1>
        <p className="text-sm text-muted-foreground">
          Packages are versioned. Existing subscriptions keep the price and benefits purchased at confirmation.
        </p>
      </div>

      {canManage && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{editingPackageId ? "Edit package" : "Create package"}</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-3 md:grid-cols-2"
                onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  savePackage.mutate();
                }}
              >
                <div>
                  <Label htmlFor="package-title">Title</Label>
                  <Input id="package-title" data-testid="input-package-title" value={packageForm.title} onChange={(e) => setPackageForm((current) => ({ ...current, title: e.target.value }))} required />
                </div>
                <div>
                  <Label htmlFor="package-programme">Programme</Label>
                  <Input id="package-programme" data-testid="input-package-programme" value={packageForm.programme} onChange={(e) => setPackageForm((current) => ({ ...current, programme: e.target.value }))} placeholder="tidi-soccer-school" />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="package-description">Description</Label>
                  <Textarea id="package-description" data-testid="input-package-description" value={packageForm.description} onChange={(e) => setPackageForm((current) => ({ ...current, description: e.target.value }))} />
                </div>
                <div className="md:col-span-2 space-y-2">
                  <Label>Benefits</Label>
                  {packageForm.benefits.map((benefit, index) => (
                    <div key={`benefit-${index}`} className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
                      <Input
                        aria-label={`Benefit key ${index + 1}`}
                        data-testid={`input-benefit-key-${index}`}
                        placeholder="squad_training"
                        value={benefit.key}
                        onChange={(e) => setPackageForm((current) => ({
                          ...current,
                          benefits: current.benefits.map((item, itemIndex) => itemIndex === index ? { ...item, key: e.target.value } : item),
                        }))}
                      />
                      <Input
                        aria-label={`Benefit label ${index + 1}`}
                        data-testid={`input-benefit-label-${index}`}
                        placeholder="Squad training"
                        value={benefit.label}
                        onChange={(e) => setPackageForm((current) => ({
                          ...current,
                          benefits: current.benefits.map((item, itemIndex) => itemIndex === index ? { ...item, label: e.target.value } : item),
                        }))}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setPackageForm((current) => ({
                          ...current,
                          benefits: current.benefits.filter((_, itemIndex) => itemIndex !== index),
                        }))}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPackageForm((current) => ({
                      ...current,
                      benefits: [...current.benefits, { key: "", label: "" }],
                    }))}
                  >
                    Add benefit
                  </Button>
                </div>
                <div className="md:col-span-2 flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={packageForm.allowPause}
                      data-testid="checkbox-allow-pause"
                      onCheckedChange={(checked) => setPackageForm((current) => ({ ...current, allowPause: Boolean(checked) }))}
                    />
                    Allow pause
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={packageForm.allowCancel}
                      data-testid="checkbox-allow-cancel"
                      onCheckedChange={(checked) => setPackageForm((current) => ({ ...current, allowCancel: Boolean(checked) }))}
                    />
                    Allow cancel
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={packageForm.allowChange}
                      data-testid="checkbox-allow-change"
                      onCheckedChange={(checked) => setPackageForm((current) => ({ ...current, allowChange: Boolean(checked) }))}
                    />
                    Allow package change
                  </label>
                </div>
                <div>
                  <Label htmlFor="package-frequency">Billing frequency</Label>
                  <select
                    id="package-frequency"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    data-testid="select-package-frequency"
                    value={packageForm.billingFrequency}
                    onChange={(e) => setPackageForm((current) => ({ ...current, billingFrequency: e.target.value as PackageOffer["billingFrequency"] }))}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="termly">Termly</option>
                    <option value="annual">Annual</option>
                    <option value="one_off">One-off</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="package-price">Recurring price (£)</Label>
                  <Input id="package-price" data-testid="input-package-price" value={packageForm.recurringPrice} onChange={(e) => setPackageForm((current) => ({ ...current, recurringPrice: e.target.value }))} />
                </div>
                <div>
                  <Label htmlFor="package-initial">Initial fee (£)</Label>
                  <Input id="package-initial" data-testid="input-package-initial" value={packageForm.initialFee} onChange={(e) => setPackageForm((current) => ({ ...current, initialFee: e.target.value }))} />
                </div>
                <div>
                  <Label htmlFor="package-notice">Notice period (days)</Label>
                  <Input id="package-notice" data-testid="input-package-notice" value={packageForm.noticePeriodDays} onChange={(e) => setPackageForm((current) => ({ ...current, noticePeriodDays: e.target.value }))} />
                </div>
                <div className="md:col-span-2 flex flex-wrap gap-2">
                  <Button type="submit" data-testid="button-save-package" disabled={savePackage.isPending}>
                    {editingPackageId ? "Save new version" : "Create draft"}
                  </Button>
                  {editingPackageId && (
                    <Button type="button" data-testid="button-publish-package" onClick={() => publishPackage.mutate(editingPackageId)}>
                      Publish package
                    </Button>
                  )}
                  <Button type="button" variant="outline" onClick={() => { setEditingPackageId(null); setPackageForm(emptyPackageForm); }}>
                    New package
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Optional bolt-on</CardTitle></CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              <div>
                <Label htmlFor="bolt-on-title">Title</Label>
                <Input id="bolt-on-title" data-testid="input-bolt-on-title" value={boltOnTitle} onChange={(e) => setBoltOnTitle(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="bolt-on-price">Price (£)</Label>
                <Input id="bolt-on-price" data-testid="input-bolt-on-price" value={boltOnPrice} onChange={(e) => setBoltOnPrice(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="bolt-on-key">Entitlement key</Label>
                <Input id="bolt-on-key" data-testid="input-bolt-on-key" value={boltOnKey} onChange={(e) => setBoltOnKey(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="bolt-on-package">Linked package</Label>
                <select
                  id="bolt-on-package"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  data-testid="select-bolt-on-package"
                  value={boltOnPackageId}
                  onChange={(e) => setBoltOnPackageId(e.target.value)}
                >
                  <option value="">Club-wide</option>
                  {staffPackages.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>{pkg.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <Button data-testid="button-save-bolt-on" onClick={() => createBoltOn.mutate()} disabled={createBoltOn.isPending || !boltOnTitle}>
                  Create and publish bolt-on
                </Button>
              </div>
              <div className="md:col-span-2 space-y-2">
                {(boltOnsQuery.data?.boltOns ?? []).map((boltOn) => (
                  <p key={boltOn.id} className="text-sm" data-testid={`staff-bolt-on-${boltOn.title}`}>
                    {boltOn.title} · {boltOn.status} · {formatPenceAsGbp(boltOn.pricePence)} · {boltOn.entitlementKeys.join(", ")}
                  </p>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Club packages ({publishedCount} published)</h2>
            {staffPackages.map((pkg) => (
              <Card key={pkg.id} data-testid={`staff-package-${pkg.id}`}>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2 text-lg">
                    <span>{pkg.title}</span>
                    <Badge>{pkg.status} · v{pkg.currentVersion}</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-sm">{pkg.description}</p>
                  <p className="text-sm" data-testid={`staff-package-price-${pkg.id}`}>
                    {formatPenceAsGbp(pkg.recurringPricePence)} / {pkg.billingFrequency.replace("_", " ")}
                    {pkg.initialFeePence > 0 ? ` · initial ${formatPenceAsGbp(pkg.initialFeePence)}` : ""}
                  </p>
                  <p className="text-sm">Benefits: {pkg.benefits.map((benefit) => benefit.label).join(", ") || "None"}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" data-testid={`button-edit-package-${pkg.id}`} onClick={() => startEdit(pkg)}>Edit</Button>
                    {pkg.status !== "published" && (
                      <Button data-testid={`button-publish-${pkg.id}`} onClick={() => publishPackage.mutate(pkg.id)}>Publish</Button>
                    )}
                    {pkg.status !== "archived" && (
                      <Button variant="outline" onClick={() => archivePackage.mutate(pkg.id)}>Archive</Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader><CardTitle>Club subscriptions</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {(subscriptionsQuery.data?.subscriptions ?? []).map((subscription) => (
                <p key={subscription.id} className="text-sm">
                  {subscription.playerName || "Player"} · {subscription.purchasedTitle} · {subscription.status} · {formatPenceAsGbp(subscription.purchasedRecurringPricePence)}
                </p>
              ))}
              {(subscriptionsQuery.data?.subscriptions ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">No subscriptions yet.</p>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {isParent && (
        <>
          <Card>
            <CardHeader><CardTitle>Compare packages</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="max-w-sm">
                <Label htmlFor="membership-child">Child</Label>
                <select
                  id="membership-child"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  data-testid="select-membership-child"
                  value={playerId}
                  onChange={(e) => {
                    setSelectedPlayerId(e.target.value);
                    setSelectedPackageId("");
                    setSelectedBoltOnIds([]);
                    setPreview(null);
                  }}
                >
                  {players.map((player) => (
                    <option key={player.id} value={player.id}>{player.name}</option>
                  ))}
                </select>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {(offersQuery.data?.offers.packages ?? []).map((pkg) => (
                  <Card key={pkg.id} data-testid={`offer-package-${pkg.title}`}>
                    <CardHeader>
                      <CardTitle className="text-lg">{pkg.title}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <p className="text-sm">{pkg.description}</p>
                      <p className="font-medium" data-testid={`offer-price-${pkg.title}`}>
                        {formatPenceAsGbp(pkg.recurringPricePence)} / {pkg.billingFrequency.replace("_", " ")}
                      </p>
                      <p className="text-sm">Initial payment {formatPenceAsGbp(pkg.initialFeePence)}</p>
                      <ul className="text-sm list-disc pl-5">
                        {pkg.benefits.map((benefit) => <li key={benefit.key}>{benefit.label}</li>)}
                      </ul>
                      <Button
                        variant={selectedPackageId === pkg.id ? "default" : "outline"}
                        data-testid={`button-select-package-${pkg.title}`}
                        onClick={() => {
                          setSelectedPackageId(pkg.id);
                          setSelectedBoltOnIds([]);
                          setPreview(null);
                        }}
                      >
                        {selectedPackageId === pkg.id ? "Selected" : "Select package"}
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {selectedPackage && (
                <div className="space-y-3" data-testid="bolt-on-picker">
                  <h3 className="font-medium">Optional bolt-ons</h3>
                  {availableBoltOns.map((boltOn) => (
                    <label key={boltOn.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={selectedBoltOnIds.includes(boltOn.id)}
                        data-testid={`checkbox-bolt-on-${boltOn.title}`}
                        onCheckedChange={(checked) => {
                          setSelectedBoltOnIds((current) => checked
                            ? [...current, boltOn.id]
                            : current.filter((id) => id !== boltOn.id));
                          setPreview(null);
                        }}
                      />
                      {boltOn.title} · {formatPenceAsGbp(boltOn.pricePence)} / {boltOn.billingFrequency.replace("_", " ")}
                    </label>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <Button data-testid="button-preview-membership" onClick={() => previewSelection.mutate()} disabled={!selectedPackageId}>
                      Preview payment schedule
                    </Button>
                  </div>
                </div>
              )}

              {preview && (
                <div className="rounded-md border p-4 space-y-2" data-testid="membership-preview">
                  <p data-testid="preview-initial-payment">Initial payment: {formatPenceAsGbp(preview.initialPaymentPence)}</p>
                  <p data-testid="preview-recurring">
                    Recurring: {formatPenceAsGbp(preview.recurringPricePence)} / {preview.billingFrequency.replace("_", " ")}
                  </p>
                  <p>Pending balance if confirmed: {formatPenceAsGbp(preview.pendingBalancePence)}</p>
                  <ul className="text-sm space-y-1" data-testid="preview-schedule">
                    {preview.schedule.map((item, index) => (
                      <li key={`${item.description}-${index}`}>
                        {item.description}: {formatPenceAsGbp(item.amountPence)} due {new Date(item.dueDate).toLocaleDateString("en-GB")}
                      </li>
                    ))}
                  </ul>
                  <Button data-testid="button-confirm-membership" onClick={() => confirmSelection.mutate()}>
                    Confirm membership
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Current memberships</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {dashboardChildren.map((child) => (
                <div key={child.playerId} className="rounded-md border p-3 space-y-2" data-testid={`parent-membership-${child.playerName}`}>
                  <div className="flex items-center justify-between">
                    <p className="font-medium">{child.playerName}</p>
                    <Badge>{child.subscription?.status ?? "none"}</Badge>
                  </div>
                  {child.subscription ? (
                    <>
                      <p data-testid={`parent-package-${child.playerName}`}>{child.subscription.purchasedTitle}</p>
                      <p data-testid={`parent-price-${child.playerName}`}>
                        Purchased price {formatPenceAsGbp(child.subscription.purchasedRecurringPricePence)}
                      </p>
                      <p data-testid={`parent-boltons-${child.playerName}`}>
                        Bolt-ons: {child.subscription.boltOns.map((boltOn) => boltOn.purchasedTitle).join(", ") || "None"}
                      </p>
                      <p data-testid={`parent-entitlements-${child.playerName}`}>
                        Active benefits: {(child.activeBenefits?.map((benefit) => benefit.label).join(", ") || child.entitlements.join(", ")) || "None"}
                      </p>
                      <MembershipCheckoutPanel
                        playerId={child.playerId}
                        clubId={child.clubId}
                        subscription={child.subscription}
                      />
                      <p className="text-sm">Pending balance {formatPenceAsGbp(child.subscription.pendingBalancePence)}</p>
                      <ul className="text-sm space-y-1" data-testid={`parent-schedule-${child.playerName}`}>
                        {child.subscription.schedule.map((item) => (
                          <li key={item.id}>
                            {item.description}: {formatPenceAsGbp(item.amountPence)} due {new Date(item.dueDate).toLocaleDateString("en-GB")} · {item.status}
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-2">
                        {child.subscription.purchasedAllowPause && child.subscription.status === "active" && (
                          <Button variant="outline" onClick={() => lifecycle.mutate(`/api/membership-subscriptions/${child.subscription!.id}/pause`)}>Pause</Button>
                        )}
                        {child.subscription.status === "paused" && (
                          <Button variant="outline" onClick={() => lifecycle.mutate(`/api/membership-subscriptions/${child.subscription!.id}/resume`)}>Resume</Button>
                        )}
                        {child.subscription.purchasedAllowCancel && child.subscription.status !== "cancel_pending" && (
                          <Button variant="outline" onClick={() => lifecycle.mutate(`/api/membership-subscriptions/${child.subscription!.id}/cancel`)}>Cancel</Button>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">No package selected.</p>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
