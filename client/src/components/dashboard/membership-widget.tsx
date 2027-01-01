import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { formatPenceAsGbp } from "@/lib/money";

type DashboardChild = {
  playerId: string;
  playerName: string;
  entitlements: string[];
  subscription: {
    purchasedTitle: string;
    status: string;
    purchasedRecurringPricePence: number;
    purchasedBillingFrequency: string;
    pendingBalancePence: number;
    boltOns: Array<{ purchasedTitle: string }>;
    schedule: Array<{ status: string; amountPence: number; dueDate: string; description: string }>;
  } | null;
};

export default function MembershipWidget() {
  const { hasRole } = useAuth();
  const dashboardQuery = useQuery<{ success: boolean; dashboard: { children: DashboardChild[] } }>({
    queryKey: ["/api/memberships/mine"],
    enabled: hasRole("parent"),
  });

  if (!hasRole("parent")) return null;

  const children = dashboardQuery.data?.dashboard.children ?? [];

  return (
    <Card data-testid="membership-widget">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle>Memberships</CardTitle>
        <Button asChild variant="outline" size="sm">
          <Link href="/memberships">Manage</Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {dashboardQuery.isLoading && <p className="text-sm text-muted-foreground">Loading memberships…</p>}
        {!dashboardQuery.isLoading && children.length === 0 && (
          <p className="text-sm text-muted-foreground">Add a child to compare membership packages.</p>
        )}
        {children.map((child) => (
          <div key={child.playerId} className="rounded-md border p-3 space-y-2" data-testid={`membership-child-${child.playerId}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">{child.playerName}</p>
              <Badge>{child.subscription?.status ?? "No package"}</Badge>
            </div>
            {child.subscription ? (
              <>
                <p data-testid={`membership-package-${child.playerId}`}>{child.subscription.purchasedTitle}</p>
                <p className="text-sm text-muted-foreground">
                  {formatPenceAsGbp(child.subscription.purchasedRecurringPricePence)} / {child.subscription.purchasedBillingFrequency.replace("_", " ")}
                  {" · "}
                  Pending {formatPenceAsGbp(child.subscription.pendingBalancePence)}
                </p>
                {child.subscription.boltOns.length > 0 && (
                  <p className="text-sm" data-testid={`membership-boltons-${child.playerId}`}>
                    Bolt-ons: {child.subscription.boltOns.map((boltOn) => boltOn.purchasedTitle).join(", ")}
                  </p>
                )}
                {child.entitlements.length > 0 && (
                  <p className="text-sm" data-testid={`membership-entitlements-${child.playerId}`}>
                    Entitlements: {child.entitlements.join(", ")}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No package selected yet.</p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
