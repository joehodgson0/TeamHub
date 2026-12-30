import { FormEvent, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { registrationMissingLabel } from "@shared/registration-readiness";

export default function PoliciesPage() {
  const { user, isClubManager, isAdmin } = useAuth();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const focusPlayerId = params.get("playerId") || "";
  const clubId = params.get("clubId") || user?.activeClubId || user?.clubId || "";
  const canManage = isClubManager || isAdmin || user?.roles?.includes("secretary");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [required, setRequired] = useState(true);
  const [programme, setProgramme] = useState("");
  const [expiryDays, setExpiryDays] = useState("");
  const [versionDrafts, setVersionDrafts] = useState<Record<string, string>>({});
  const [waiverReasons, setWaiverReasons] = useState<Record<string, string>>({});
  const [teamFilter, setTeamFilter] = useState("all");

  const clubQuery = useQuery<any>({ queryKey: ["/api/clubs", clubId], enabled: Boolean(clubId && canManage) });
  const policiesQuery = useQuery<any>({ queryKey: ["/api/clubs", clubId, "policies"], enabled: Boolean(clubId && canManage) });
  const consentQuery = useQuery<any>({ queryKey: ["/api/clubs", clubId, "consent"], enabled: Boolean(clubId && canManage) });
  const teamsQuery = useQuery<any>({ queryKey: ["/api/teams/club", clubId], enabled: Boolean(clubId && canManage) });
  const teams = teamsQuery.data?.teams ?? [];
  const readinessQuery = useQuery<any>({
    queryKey: ["/api/clubs", clubId, "registrations"],
    enabled: Boolean(clubId && canManage),
  });

  const createPolicy = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/clubs/${clubId}/policies`, {
        title, body, required, programme: programme || null,
      });
      return response.json();
    },
    onSuccess: async () => {
      setTitle(""); setBody(""); setProgramme("");
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "policies"] });
    },
  });

  const publishVersion = useMutation({
    mutationFn: async (policyId: string) => {
      const response = await apiRequest("POST", `/api/policies/${policyId}/versions`, {
        body: versionDrafts[policyId],
      });
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "policies"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "consent"] });
    },
  });

  const saveExpiry = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PUT", `/api/clubs/${clubId}/trial-expiry`, {
        trialExpiryDays: expiryDays ? Number(expiryDays) : null,
      });
      return response.json();
    },
  });

  const waive = useMutation({
    mutationFn: async (playerId: string) => {
      const response = await apiRequest("POST", `/api/registrations/${playerId}/waiver`, {
        reason: waiverReasons[playerId],
      });
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "registrations"] });
    },
  });

  const policies = policiesQuery.data?.policies ?? [];
  const consentRows = consentQuery.data?.rows ?? [];
  const readinessRows = (readinessQuery.data?.registrations ?? [])
    .filter((row: any) => teamFilter === "all" || row.teamId === teamFilter)
    .filter((row: any) => !focusPlayerId || row.playerId === focusPlayerId);
  const currentExpiry = clubQuery.data?.club?.trialExpiryDays;

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    createPolicy.mutate();
  };

  const clubName = useMemo(() => clubQuery.data?.club?.name || "Club", [clubQuery.data]);

  if (!clubId) return <p>Join a club to manage policies.</p>;
  if (!canManage) return <p role="alert">Only club managers can open policies and registration readiness.</p>;

  return (
    <div className="space-y-6" data-testid="policies-page">
      <div>
        <h1 className="text-2xl font-bold">Policies and registration</h1>
        <p className="text-muted-foreground">{clubName}: versioned consent, trial settings and readiness.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>Trial expiry</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Label htmlFor="trial-expiry">Days until trial expiry (leave blank for no expiry)</Label>
            <Input id="trial-expiry" value={expiryDays} onChange={(e) => setExpiryDays(e.target.value)} placeholder={currentExpiry ? String(currentExpiry) : "No expiry"} />
          </div>
          <Button onClick={() => saveExpiry.mutate()} disabled={saveExpiry.isPending}>Save trial setting</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Create policy</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={onCreate}>
            <div><Label htmlFor="policy-title">Title</Label><Input id="policy-title" value={title} onChange={(e) => setTitle(e.target.value)} required /></div>
            <div><Label htmlFor="policy-programme">Programme (optional)</Label><Input id="policy-programme" value={programme} onChange={(e) => setProgramme(e.target.value)} /></div>
            <div><Label htmlFor="policy-body">Wording</Label><Textarea id="policy-body" value={body} onChange={(e) => setBody(e.target.value)} required /></div>
            <div className="flex items-center gap-2"><Switch checked={required} onCheckedChange={setRequired} id="policy-required" /><Label htmlFor="policy-required">Required for registration</Label></div>
            <Button type="submit" disabled={createPolicy.isPending}>Publish policy</Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {policies.map((policy: any) => (
          <Card key={policy.id}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2 text-lg">
                <span>{policy.title}</span>
                <Badge>{policy.required ? "Required" : "Optional"} · v{policy.currentVersion}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm whitespace-pre-wrap">{policy.currentBody}</p>
              <p className="text-xs text-muted-foreground">{policy.versions?.length || 1} retained version(s)</p>
              <Textarea
                placeholder="Publish updated wording"
                value={versionDrafts[policy.id] || ""}
                onChange={(e) => setVersionDrafts({ ...versionDrafts, [policy.id]: e.target.value })}
              />
              <Button size="sm" onClick={() => publishVersion.mutate(policy.id)} disabled={!versionDrafts[policy.id]}>Publish new version</Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader><CardTitle>Registration readiness</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="max-w-sm">
            <Label htmlFor="readiness-team">Team</Label>
            <select
              id="readiness-team"
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              data-testid="select-readiness-team"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
            >
              <option value="all">All club teams and trialists</option>
              {teams.map((team: any) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </select>
          </div>
          {readinessRows.length === 0 ? <p className="text-sm text-muted-foreground">No players found for this club view yet.</p> : readinessRows.map((row: any) => (
            <div key={row.playerId} className={`rounded-lg border p-3 space-y-2 ${focusPlayerId === row.playerId ? "border-primary" : ""}`}>
              <div className="flex items-center justify-between">
                <p className="font-medium">{row.playerName}{row.teamName ? ` · ${row.teamName}` : ""}</p>
                <Badge variant="secondary">{row.membershipStatus}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {row.membershipStatus === "full_member"
                  ? "Full member"
                  : row.ready
                    ? "Ready for promotion"
                    : `Missing: ${(row.missing || []).map((item: string) => registrationMissingLabel(item)).join("; ")}`}
              </p>
              {row.trialExpiresAt && (
                <p className="text-sm">Trial expires on {new Date(row.trialExpiresAt).toLocaleDateString("en-GB")}</p>
              )}
              {row.membershipStatus === "trialist" && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    placeholder="Waiver reason"
                    value={waiverReasons[row.playerId] || ""}
                    onChange={(e) => setWaiverReasons({ ...waiverReasons, [row.playerId]: e.target.value })}
                  />
                  <Button variant="outline" onClick={() => waive.mutate(row.playerId)} disabled={!waiverReasons[row.playerId]}>Record payment waiver</Button>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Outstanding consent</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {consentRows
            .filter((row: any) => !focusPlayerId || row.playerId === focusPlayerId)
            .map((row: any) => (
            <div key={row.playerId} className={`text-sm ${focusPlayerId === row.playerId ? "rounded-md border border-primary/40 bg-primary/5 p-2" : ""}`} data-testid={`policy-player-${row.playerId}`}>
              <span className="font-medium">{row.playerName}</span>
              {": "}
              {row.outstanding?.length ? row.outstanding.map((item: any) => policies.find((policy: any) => policy.id === item.policyId)?.title || item.policyId).join(", ") : "up to date"}
            </div>
          ))}
          {focusPlayerId && (
            <p className="text-sm text-muted-foreground">Showing consent for the player opened from Administration.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
