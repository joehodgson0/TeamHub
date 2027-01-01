import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ASSIGNABLE_STAFF_ROLES, staffRoleLabel } from "@shared/staff-permissions";
import { displayUserName } from "@shared/display-identity";

type TeamOption = { id: string; name: string };

type StaffRow = {
  userId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  roles: string[];
  staffRoles: string[];
  teamIds: string[];
  teams: TeamOption[];
};

type AuditRow = {
  id: string;
  actorEmail: string;
  targetUserId: string;
  action: "assign" | "remove";
  role: string;
  teamId: string | null;
  createdAt: string;
};

export default function StaffPage() {
  const { user } = useAuth();
  const clubId = user?.activeClubId || user?.clubId || "";
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<(typeof ASSIGNABLE_STAFF_ROLES)[number]>("secretary");
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [error, setError] = useState("");

  const staffQuery = useQuery<{ staff: StaffRow[]; teams: TeamOption[]; assignableRoles: string[] }>({
    queryKey: ["/api/clubs", clubId, "staff"],
    enabled: Boolean(clubId),
    queryFn: async () => {
      const response = await fetch(`/api/clubs/${clubId}/staff`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load staff");
      return body;
    },
  });
  const auditQuery = useQuery<{ audits: AuditRow[] }>({
    queryKey: ["/api/clubs", clubId, "staff", "audits"],
    enabled: Boolean(clubId),
    queryFn: async () => {
      const response = await fetch(`/api/clubs/${clubId}/staff/audits`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load staff audit");
      return body;
    },
  });

  const staffById = useMemo(() => {
    return new Map((staffQuery.data?.staff || []).map((row) => [row.userId, row]));
  }, [staffQuery.data]);
  const teamsById = useMemo(() => {
    return new Map((staffQuery.data?.teams || []).map((team) => [team.id, team]));
  }, [staffQuery.data]);

  const assign = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/clubs/${clubId}/staff`, {
      email,
      role,
      teamIds: role === "coach" ? teamIds : undefined,
    }),
    onSuccess: async () => {
      setEmail("");
      setTeamIds([]);
      setError("");
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "staff"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "staff", "audits"] });
    },
    onError: (err: Error) => setError(err.message.replace(/^\d+:\s*/, "")),
  });
  const remove = useMutation({
    mutationFn: async (input: { userId: string; role: string; teamId?: string }) =>
      apiRequest("DELETE", `/api/clubs/${clubId}/staff`, input),
    onSuccess: async () => {
      setError("");
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "staff"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "staff", "audits"] });
    },
    onError: (err: Error) => setError(err.message.replace(/^\d+:\s*/, "")),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    assign.mutate();
  };

  const toggleTeam = (teamId: string) => {
    setTeamIds((current) => current.includes(teamId) ? current.filter((id) => id !== teamId) : [...current, teamId]);
  };

  return (
    <div className="space-y-6" data-testid="staff-page">
      <div>
        <h1 className="text-2xl font-bold">Staff roles</h1>
        <p className="text-muted-foreground">Assign club staff roles. A coach can cover one or more teams. Nobody can grant a role to themselves, and admin cannot be granted here.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>Assign a staff role</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-[1fr_220px_auto]" onSubmit={onSubmit}>
            <div>
              <Label htmlFor="staff-email">Club member email</Label>
              <Input id="staff-email" data-testid="input-staff-email" value={email} onChange={(event) => setEmail(event.target.value)} />
            </div>
            <div>
              <Label htmlFor="staff-role">Role</Label>
              <select
                id="staff-role"
                data-testid="select-staff-role"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={role}
                onChange={(event) => {
                  setRole(event.target.value as typeof role);
                  setTeamIds([]);
                }}
              >
                {ASSIGNABLE_STAFF_ROLES.map((value) => (
                  <option key={value} value={value}>{staffRoleLabel(value)}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <Button
                type="submit"
                data-testid="button-assign-staff"
                disabled={!email || assign.isPending || (role === "coach" && teamIds.length === 0)}
              >
                Assign role
              </Button>
            </div>
          </form>
          {role === "coach" && (
            <fieldset className="mt-4 space-y-2" data-testid="coach-team-assignment">
              <legend className="text-sm font-medium">Teams this coach can manage</legend>
              {(staffQuery.data?.teams || []).map((team) => (
                <label key={team.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={teamIds.includes(team.id)}
                    onCheckedChange={() => toggleTeam(team.id)}
                    data-testid={`checkbox-assign-team-${team.id}`}
                  />
                  {team.name}
                </label>
              ))}
            </fieldset>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>People in this club</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(staffQuery.data?.staff || []).map((row) => (
            <div key={row.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3" data-testid={`staff-row-${row.userId}`}>
              <div>
                <p className="font-medium">{displayUserName(row)}</p>
                <p className="text-sm text-muted-foreground">{row.email}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {row.roles.map((held) => <Badge key={held} variant="secondary">{staffRoleLabel(held)}</Badge>)}
                </div>
                {row.staffRoles.includes("coach") && (
                  <div className="mt-2 flex flex-wrap gap-2" data-testid={`coach-teams-${row.userId}`}>
                    {(row.teams || []).length === 0 ? (
                      <p className="text-sm text-muted-foreground">No teams assigned</p>
                    ) : (row.teams || []).map((team) => (
                      <Badge key={team.id} variant="outline">{team.name}</Badge>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {row.staffRoles.includes("coach") && (row.teams || []).map((team) => (
                  <Button
                    key={`${row.userId}-${team.id}`}
                    variant="outline"
                    size="sm"
                    data-testid={`button-remove-team-${row.userId}-${team.id}`}
                    onClick={() => remove.mutate({ userId: row.userId, role: "coach", teamId: team.id })}
                  >
                    Remove {team.name}
                  </Button>
                ))}
                {row.staffRoles.map((held) => (
                  <Button
                    key={held}
                    variant="outline"
                    size="sm"
                    data-testid={`button-remove-${row.userId}-${held}`}
                    onClick={() => remove.mutate({ userId: row.userId, role: held })}
                  >
                    Remove {staffRoleLabel(held)}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Audit trail</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {(auditQuery.data?.audits || []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No staff role changes recorded yet.</p>
          ) : (auditQuery.data?.audits || []).map((row) => {
            const target = staffById.get(row.targetUserId);
            const team = row.teamId ? teamsById.get(row.teamId) : undefined;
            return (
              <p key={row.id} className="text-sm" data-testid={`staff-audit-${row.id}`}>
                {row.actorEmail} {row.action === "assign" ? "assigned" : "removed"} {staffRoleLabel(row.role)}
                {team ? ` for ${team.name}` : ""}
                {target ? ` · ${target.email}` : ""} · {new Date(row.createdAt).toLocaleString()}
              </p>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
