import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { MailPlus, Users } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { TrialistRequest } from "@shared/schema";

type TrialistDashboard = {
  success: boolean;
  teams: Array<{ id: string; name: string; ageGroup: string }>;
  requests: Array<Pick<TrialistRequest, "id" | "teamId" | "email" | "status" | "invitationExpiresAt" | "createdAt"> & {
    teamName: string;
    ageGroup: string;
  }>;
};

const statusLabels: Record<TrialistRequest["status"], string> = {
  pending_review: "Waiting for coach approval",
  invited: "Invitation sent",
  rejected: "Not approved",
  accepted: "Accepted",
  expired: "Invitation expired",
};

export default function TrialistInviteSection() {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const { data, isLoading, isError, error } = useQuery<TrialistDashboard>({
    queryKey: ["/api/trialist-invitations/mine"],
    queryFn: async () => {
      const response = await fetch("/api/trialist-invitations/mine", { credentials: "include" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to load trialist invitations");
      return result;
    },
    staleTime: 30_000,
  });

  const createRequest = useMutation({
    mutationFn: async (teamId: string) => {
      if (!teamId) throw new Error("Choose a team first");
      const response = await apiRequest("POST", `/api/teams/${teamId}/trialist-invitations`, { email });
      return response.json();
    },
    onSuccess: async () => {
      setEmail("");
      await queryClient.invalidateQueries({ queryKey: ["/api/trialist-invitations/mine"] });
      toast({
        title: "Request sent to the coach",
        description: "The other family will only receive an invitation if a coach approves it.",
      });
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: "Could not request a trial", description: error.message });
    },
  });

  const activeTeamId = data?.teams.some((team) => team.id === selectedTeamId)
    ? selectedTeamId
    : data?.teams[0]?.id || "";

  return (
    <Card data-testid="card-trialist-invite">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="h-5 w-5 text-primary" />
          Invite a family to trial
        </CardTitle>
        <CardDescription>
          A coach must approve the request before the family is emailed. They add their child&apos;s details after accepting.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError && (
          <p className="text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load your trialist requests."}
          </p>
        )}
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading teams…</p>
        ) : !data?.teams.length ? (
          <p className="text-sm text-muted-foreground">
            You can invite a family after one of your children is linked to a team.
          </p>
        ) : (
          <>
            {data.teams.length > 1 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Choose a team</p>
                <div className="flex flex-wrap gap-2">
                  {data.teams.map((team) => (
                    <Button
                      key={team.id}
                      type="button"
                      size="sm"
                      variant={activeTeamId === team.id ? "default" : "outline"}
                      onClick={() => setSelectedTeamId(team.id)}
                    >
                      {team.name} · {team.ageGroup}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <Input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Another parent’s email"
                autoComplete="email"
                data-testid="input-trialist-email"
              />
              <Button
                type="button"
                disabled={!email.trim() || !activeTeamId || createRequest.isPending}
                onClick={() => createRequest.mutate(activeTeamId)}
              >
                <MailPlus className="mr-2 h-4 w-4" />
                {createRequest.isPending ? "Sending…" : "Request trial"}
              </Button>
            </div>
          </>
        )}

        {!!data?.requests.length && (
          <div className="space-y-2 border-t pt-4">
            <h3 className="text-sm font-semibold">Your requests</h3>
            {data.requests.map((request) => (
              <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{request.teamName} · {request.ageGroup}</p>
                  <p className="truncate text-xs text-muted-foreground">{request.email}</p>
                </div>
                <Badge variant={request.status === "rejected" ? "destructive" : "secondary"}>
                  {statusLabels[request.status]}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
