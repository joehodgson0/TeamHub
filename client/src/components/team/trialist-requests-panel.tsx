import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, ClipboardCheck, X } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import type { TrialistRequest } from "@shared/schema";

type TeamRequests = {
  success: boolean;
  requests: Array<Pick<TrialistRequest, "id" | "email" | "createdAt">>;
};

export default function TrialistRequestsPanel({ teamId }: { teamId: string }) {
  const { toast } = useToast();
  const queryKey = ["/api/teams", teamId, "trialist-invitations"];
  const { data, isLoading, isError, error } = useQuery<TeamRequests>({
    queryKey,
    queryFn: async () => {
      const response = await fetch(`/api/teams/${teamId}/trialist-invitations`, { credentials: "include" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to load requests");
      return result;
    },
    staleTime: 30_000,
  });

  const review = useMutation({
    mutationFn: async ({ requestId, decision }: { requestId: string; decision: "approve" | "reject" }) => {
      const response = await apiRequest("POST", `/api/trialist-invitations/${requestId}/review`, { decision });
      return response.json();
    },
    onSuccess: async (_result, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: ["/api/trialist-invitations/mine"] }),
      ]);
      toast({
        title: variables.decision === "approve" ? "Trial approved" : "Request declined",
        description: variables.decision === "approve"
          ? "An invitation has been emailed to the family."
          : "No invitation was sent.",
      });
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: "Could not review request", description: error.message });
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  return (
    <div className="rounded-md border bg-background/70 p-3 space-y-3" data-testid={`trialist-requests-${teamId}`}>
      <div className="flex items-center gap-2 text-sm font-medium">
        <ClipboardCheck className="h-4 w-4" />
        Trialist requests
      </div>
      {isLoading ? (
        <p className="text-xs text-muted-foreground">Loading requests…</p>
      ) : isError ? (
        <p className="text-xs text-destructive">
          {error instanceof Error ? error.message : "Could not load trialist requests."}
        </p>
      ) : !data?.requests.length ? (
        <p className="text-xs text-muted-foreground">No pending requests.</p>
      ) : (
        <div className="space-y-2">
          {data.requests.map((request) => (
            <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{request.email}</p>
                <p className="text-xs text-muted-foreground">
                  Requested {new Date(request.createdAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={review.isPending}
                  onClick={() => review.mutate({ requestId: request.id, decision: "approve" })}
                >
                  <Check className="mr-1 h-4 w-4" />
                  Approve and invite
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={review.isPending}
                  onClick={() => review.mutate({ requestId: request.id, decision: "reject" })}
                >
                  <X className="mr-1 h-4 w-4" />
                  Reject
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
