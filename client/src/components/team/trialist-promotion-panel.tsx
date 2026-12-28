import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { registrationMissingLabel } from "@shared/registration-readiness";

export default function TrialistPromotionPanel({ teamId }: { teamId: string }) {
  const { toast } = useToast();
  const query = useQuery<any>({
    queryKey: ["/api/teams", teamId, "registrations"],
    enabled: Boolean(teamId),
  });
  const promote = useMutation({
    mutationFn: async (playerId: string) => {
      const response = await apiRequest("POST", `/api/registrations/${playerId}/promote`, {});
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Player promoted", description: "Match visibility is now enabled for this full member." });
      await queryClient.invalidateQueries({ queryKey: ["/api/teams", teamId, "registrations"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/players/team", teamId] });
      await queryClient.invalidateQueries({ queryKey: ["/api/events/all-session"] });
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: "Promotion blocked", description: error.message });
    },
  });

  const rows = (query.data?.registrations ?? []).filter((row: any) => row.membershipStatus === "trialist");
  if (query.isLoading || rows.length === 0) return null;

  return (
    <Card data-testid="trialist-promotion-panel">
      <CardHeader><CardTitle>Trialists awaiting promotion</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {rows.map((row: any) => {
          const canPromote = Boolean(row.ready);
          return (
            <div key={row.playerId} className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-medium">{row.playerName}</p>
                <Badge variant="secondary">Trialist</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {row.ready
                  ? "All registration checks are complete."
                  : `Missing: ${(row.missing || []).map((item: string) => registrationMissingLabel(item)).join("; ")}`}
              </p>
              <Button
                size="sm"
                onClick={() => promote.mutate(row.playerId)}
                disabled={promote.isPending || !canPromote}
                data-testid={`button-promote-${row.playerId}`}
              >
                Promote to full member
              </Button>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
