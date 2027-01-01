import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { getCurrentSeason } from "@/lib/season";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";

type DashboardResponse = {
  success: boolean;
  dashboard: {
    filters: { clubId: string; teamId: string | null; programme: string | null; season: string };
    fieldScope: "general" | "finance" | "welfare";
    permissions: { canViewFinance: boolean; canViewWelfare: boolean; canExport: boolean };
    options: {
      teams: Array<{ id: string; name: string; programme: string | null }>;
      programmes: string[];
    };
    totals: {
      members: number;
      activeTeams: number;
      trialists: number;
      fullMembers: number;
      readyForPromotion: number;
      outstandingPolicyReacceptances: number;
      pendingSquadNumberRequests: number;
      upcomingEvents: number;
      feeAmountDuePence: number;
      feeAmountPaidPence: number;
      feeOutstandingPence: number;
      kitOrdersPaid?: number;
      kitOrdersAwaitingFulfilment?: number;
      kitAmountPaidPence?: number;
    };
    queues: {
      registrations: Array<{ playerId: string; playerName: string; teamName: string; registrationStatus: string; href: string }>;
      policies: Array<{ playerId: string; playerName: string; teamName: string; outstandingCount: number; href: string }>;
      squadNumbers: Array<{ allocationId: string; playerName: string; teamName: string; number: number; href: string }>;
      events: Array<{ eventId: string; type: string; teamName: string; startTime: string; location: string; href: string }>;
      fees: Array<{ assignmentId: string; playerName: string; teamName: string; outstandingPence: number; status: string; href: string }>;
      membershipPaymentFailures?: Array<{ scheduleItemId: string; playerName: string; description: string; outstandingPence: number; lastFailureMessage: string | null; href: string }>;
      kitOrders?: Array<{ orderId: string; orderRef: string; playerName: string; teamName: string; displayStatus: string; totalPence: number; href: string }>;
    };
    generatedAt: string;
  };
};

function pence(value: number): string {
  return `£${(value / 100).toFixed(2)}`;
}

function SummaryCard({ label, value, testId }: { label: string; value: string | number; testId: string }) {
  return (
    <Card data-testid={testId}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-extrabold">{value}</p>
      </CardContent>
    </Card>
  );
}

export default function AdministrationPage() {
  const { user } = useAuth();
  const clubId = user?.activeClubId || user?.clubId || "";
  const [teamId, setTeamId] = useState("");
  const [programme, setProgramme] = useState("");
  const [season, setSeason] = useState(getCurrentSeason());
  const [exportError, setExportError] = useState("");
  const [welfareExport, setWelfareExport] = useState(false);
  const seasons = useMemo(() => {
    const current = getCurrentSeason();
    const startYear = Number(current.split("/")[0]);
    return [startYear - 1, startYear, startYear + 1].map((year) => `${year}/${String((year + 1) % 100).padStart(2, "0")}`);
  }, []);

  const query = new URLSearchParams();
  if (clubId) query.set("clubId", clubId);
  if (teamId) query.set("teamId", teamId);
  if (programme) query.set("programme", programme);
  if (season) query.set("season", season);

  const dashboardQuery = useQuery<DashboardResponse>({
    queryKey: ["/api/admin/dashboard", clubId, teamId, programme, season],
    queryFn: async () => {
      const response = await fetch(`/api/admin/dashboard?${query.toString()}`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load administration dashboard");
      return body;
    },
    enabled: Boolean(clubId),
  });

  const dashboard = dashboardQuery.data?.dashboard;
  const teams = dashboard?.options.teams ?? [];
  const programmes = dashboard?.options.programmes ?? [];

  const downloadExport = async (report: "members" | "registrations" | "squad_numbers" | "fees" | "kit_orders") => {
    setExportError("");
    const params = new URLSearchParams(query);
    params.set("report", report);
    if (welfareExport && dashboard?.permissions.canViewWelfare) params.set("fieldScope", "welfare");
    else if (dashboard?.fieldScope) params.set("fieldScope", dashboard.fieldScope);
    const response = await fetch(`/api/admin/exports?${params.toString()}`, { credentials: "include" });
    if (!response.ok) {
      const body = await response.json().catch(() => ({ error: "Export failed" }));
      setExportError(body.error || "Export failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${report}-${season.replace("/", "-")}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-enter space-y-7 pb-8" data-testid="admin-dashboard">
      <div className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Club operations</p>
          <h1 className="text-3xl font-extrabold" data-testid="heading-administration">Administration dashboard</h1>
          <p className="mt-1 text-muted-foreground">Live totals, work queues, and scoped exports from the club’s source records.</p>
        </div>
        {dashboard && (
          <Badge variant="secondary" data-testid="admin-field-scope">
            {dashboard.fieldScope} view
          </Badge>
        )}
      </div>

      <Card>
        <CardContent className="grid gap-4 p-5 md:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="admin-filter-team">Team</Label>
            <select
              id="admin-filter-team"
              data-testid="filter-team"
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={teamId}
              onChange={(event) => setTeamId(event.target.value)}
            >
              <option value="">All permitted teams</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="admin-filter-programme">Programme</Label>
            <select
              id="admin-filter-programme"
              data-testid="filter-programme"
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={programme}
              onChange={(event) => setProgramme(event.target.value)}
            >
              <option value="">All programmes</option>
              {programmes.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="admin-filter-season">Season</Label>
            <select
              id="admin-filter-season"
              data-testid="filter-season"
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={season}
              onChange={(event) => setSeason(event.target.value)}
            >
              {seasons.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {dashboardQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-3" aria-label="Loading administration totals">
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : dashboardQuery.isError ? (
        <Card>
          <CardContent className="py-6 text-sm text-destructive" role="alert">
            {(dashboardQuery.error as Error).message}
          </CardContent>
        </Card>
      ) : dashboard ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="admin-summary-cards">
            <SummaryCard label="Members" value={dashboard.totals.members} testId="total-members" />
            <SummaryCard label="Active teams" value={dashboard.totals.activeTeams} testId="total-teams" />
            <SummaryCard label="Trialists" value={dashboard.totals.trialists} testId="total-trialists" />
            <SummaryCard label="Full members" value={dashboard.totals.fullMembers} testId="total-full-members" />
            <SummaryCard label="Ready for promotion" value={dashboard.totals.readyForPromotion} testId="total-ready" />
            <SummaryCard label="Outstanding policies" value={dashboard.totals.outstandingPolicyReacceptances} testId="total-policies" />
            <SummaryCard label="Pending squad numbers" value={dashboard.totals.pendingSquadNumberRequests} testId="total-squad" />
            <SummaryCard label="Upcoming events" value={dashboard.totals.upcomingEvents} testId="total-events" />
            {dashboard.permissions.canViewFinance && (
              <>
                <SummaryCard label="Fees due" value={pence(dashboard.totals.feeAmountDuePence)} testId="total-fees-due" />
                <SummaryCard label="Fees paid" value={pence(dashboard.totals.feeAmountPaidPence)} testId="total-fees-paid" />
                <SummaryCard label="Outstanding balance" value={pence(dashboard.totals.feeOutstandingPence)} testId="total-fees-outstanding" />
              </>
            )}
            <SummaryCard label="Paid kit orders" value={dashboard.totals.kitOrdersPaid ?? 0} testId="total-kit-orders" />
            <SummaryCard label="Kit awaiting fulfilment" value={dashboard.totals.kitOrdersAwaitingFulfilment ?? 0} testId="total-kit-fulfilment" />
            {dashboard.permissions.canViewFinance && (
              <SummaryCard label="Kit paid" value={pence(dashboard.totals.kitAmountPaidPence ?? 0)} testId="total-kit-paid" />
            )}
          </section>

          <section className="grid gap-4 lg:grid-cols-2" data-testid="admin-work-queues">
            {dashboard.fieldScope !== "finance" && (
            <Card>
              <CardHeader><CardTitle>Registration approvals</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {dashboard.queues.registrations.length === 0 ? <p className="text-sm text-muted-foreground">No trialists waiting in this filter.</p> : dashboard.queues.registrations.map((row) => (
                  <Link key={row.playerId} href={row.href} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40" data-testid={`queue-registration-${row.playerId}`}>
                    <span><span className="font-medium">{row.playerName}</span><span className="block text-sm text-muted-foreground">{row.teamName} · {row.registrationStatus}</span></span>
                    <span className="text-sm font-semibold text-primary">Open</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
            )}
            {dashboard.fieldScope !== "finance" && (
            <Card>
              <CardHeader><CardTitle>Policy and consent</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {dashboard.queues.policies.length === 0 ? <p className="text-sm text-muted-foreground">No outstanding policy re-acceptances.</p> : dashboard.queues.policies.map((row) => (
                  <Link key={row.playerId} href={row.href} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40" data-testid={`queue-policy-${row.playerId}`}>
                    <span><span className="font-medium">{row.playerName}</span><span className="block text-sm text-muted-foreground">{row.teamName} · {row.outstandingCount} outstanding</span></span>
                    <span className="text-sm font-semibold text-primary">Open</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
            )}
            {dashboard.fieldScope !== "finance" && (
            <Card>
              <CardHeader><CardTitle>Squad-number requests</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {dashboard.queues.squadNumbers.length === 0 ? <p className="text-sm text-muted-foreground">No pending squad-number requests.</p> : dashboard.queues.squadNumbers.map((row) => (
                  <Link key={row.allocationId} href={row.href} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40" data-testid={`queue-squad-${row.allocationId}`}>
                    <span><span className="font-medium">{row.playerName}</span><span className="block text-sm text-muted-foreground">{row.teamName} · #{row.number}</span></span>
                    <span className="text-sm font-semibold text-primary">Open</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
            )}
            {dashboard.fieldScope !== "finance" && (
            <Card>
              <CardHeader><CardTitle>Upcoming events</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {dashboard.queues.events.length === 0 ? <p className="text-sm text-muted-foreground">No upcoming events in this filter.</p> : dashboard.queues.events.map((row) => (
                  <Link key={row.eventId} href={row.href} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40" data-testid={`queue-event-${row.eventId}`}>
                    <span><span className="font-medium capitalize">{row.type}</span><span className="block text-sm text-muted-foreground">{row.teamName} · {row.location}</span></span>
                    <span className="text-sm font-semibold text-primary">Open</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
            )}
            {dashboard.permissions.canViewFinance && (
              <Card className="lg:col-span-2" data-testid="admin-membership-payment-failures">
                <CardHeader><CardTitle>Membership payment failures</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {(dashboard.queues.membershipPaymentFailures ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No failed membership payments need staff action.</p> : (dashboard.queues.membershipPaymentFailures ?? []).map((row) => (
                    <Link key={row.scheduleItemId} href={row.href} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40">
                      <span><span className="font-medium">{row.playerName}</span><span className="block text-sm text-muted-foreground">{row.description} · {row.lastFailureMessage || "Payment failed"}</span></span>
                      <span className="text-sm font-semibold">{pence(row.outstandingPence)}</span>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            )}
            <Card>
              <CardHeader><CardTitle>Kit orders</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {(dashboard.queues.kitOrders ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No kit orders need attention in this filter.</p> : (dashboard.queues.kitOrders ?? []).map((row) => (
                  <Link key={row.orderId} href={row.href} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40" data-testid={`queue-kit-${row.orderId}`}>
                    <span><span className="font-medium">{row.playerName}</span><span className="block text-sm text-muted-foreground">{row.orderRef} · {row.teamName} · {row.displayStatus.replace(/_/g, " ")}</span></span>
                    <span className="text-sm font-semibold">{pence(row.totalPence)}</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
            {dashboard.permissions.canViewFinance && (
              <Card className="lg:col-span-2">
                <CardHeader><CardTitle>Fees and balances</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {dashboard.queues.fees.length === 0 ? <p className="text-sm text-muted-foreground">No outstanding fee balances.</p> : dashboard.queues.fees.map((row) => (
                    <Link key={row.assignmentId} href={row.href} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40" data-testid={`queue-fee-${row.assignmentId}`}>
                      <span><span className="font-medium">{row.playerName}</span><span className="block text-sm text-muted-foreground">{row.teamName} · {row.status}</span></span>
                      <span className="text-sm font-semibold">{pence(row.outstandingPence)}</span>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            )}
          </section>

          {dashboard.permissions.canExport && (
            <Card data-testid="admin-exports">
              <CardHeader>
                <CardTitle>Scoped CSV exports</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">Exports use the filters above and include generation metadata. Medical and welfare fields stay out of general and finance files.</p>
                {dashboard.permissions.canViewWelfare && (
                  <label className="flex items-center gap-2 text-sm" data-testid="toggle-welfare-export">
                    <input
                      type="checkbox"
                      checked={welfareExport}
                      onChange={(event) => setWelfareExport(event.target.checked)}
                    />
                    Include welfare and medical fields in membership exports
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" data-testid="export-members" onClick={() => downloadExport("members")}>Export members</Button>
                  <Button variant="outline" data-testid="export-registrations" onClick={() => downloadExport("registrations")}>Export registrations</Button>
                  <Button variant="outline" data-testid="export-squad" onClick={() => downloadExport("squad_numbers")}>Export squad numbers</Button>
                  {dashboard.permissions.canViewFinance && (
                    <Button data-testid="export-fees" onClick={() => downloadExport("fees")}>Export fees</Button>
                  )}
                  <Button variant="outline" data-testid="export-kit-orders" onClick={() => downloadExport("kit_orders")}>Export kit supplier orders</Button>
                </div>
                {exportError && <p role="alert" className="text-sm text-destructive">{exportError}</p>}
              </CardContent>
            </Card>
          )}
        </>
      ) : null}
    </div>
  );
}
