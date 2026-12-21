import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ClipboardList } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

type RegistrationRow = {
  playerId: string;
  playerName: string;
  membershipStatus: string;
  ready: boolean;
  missing: string[];
};

type OutstandingConsent = {
  playerId: string;
  playerName: string;
  policyId: string;
  title: string;
  required: boolean;
  currentVersion: number;
};

const missingLabel: Record<string, string> = {
  forms: "Complete player, emergency and medical forms",
  required_consent: "Accept required club policies",
  payment_schedule: "Set up a payment schedule",
  initial_payment: "Pay the initial fee or ask the club for a waiver",
};

export default function RegistrationActionsWidget() {
  const { user, hasRole } = useAuth();
  const registrationsQuery = useQuery<{ success: boolean; registrations: RegistrationRow[] }>({
    queryKey: ["/api/registrations/mine"],
    enabled: Boolean(user && hasRole("parent")),
  });
  const consentQuery = useQuery<{ success: boolean; outstanding: OutstandingConsent[] }>({
    queryKey: ["/api/consent/outstanding"],
    enabled: Boolean(user && hasRole("parent")),
  });

  if (!hasRole("parent")) return null;

  const registrations = registrationsQuery.data?.registrations ?? [];
  const outstanding = consentQuery.data?.outstanding ?? [];
  const incomplete = registrations.filter((row) => row.membershipStatus === "trialist" || !row.ready || outstanding.some((item) => item.playerId === row.playerId));

  return (
    <Card data-testid="registration-actions-widget">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <ClipboardList className="h-5 w-5" />
          Registration actions
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {registrationsQuery.isLoading || consentQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading outstanding steps…</p>
        ) : incomplete.length === 0 && outstanding.length === 0 ? (
          <p className="text-sm text-muted-foreground">No outstanding registration or consent actions.</p>
        ) : (
          <>
            {incomplete.map((row) => (
              <div key={row.playerId} className="rounded-lg border p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{row.playerName}</p>
                  <Badge variant="secondary">{row.membershipStatus === "trialist" ? "Trialist" : "Full member"}</Badge>
                </div>
                <ul className="text-sm text-muted-foreground list-disc pl-5">
                  {row.membershipStatus === "trialist" && row.missing.map((item) => <li key={item}>{missingLabel[item] || item}</li>)}
                  {outstanding.filter((item) => item.playerId === row.playerId).map((item) => (
                    <li key={`${item.playerId}-${item.policyId}`}>
                      {item.required ? "Re-accept" : "Respond to"} {item.title} (version {item.currentVersion})
                    </li>
                  ))}
                </ul>
                <Button asChild size="sm">
                  <Link href={`/registration/${row.playerId}`}>Continue registration</Link>
                </Button>
              </div>
            ))}
          </>
        )}
      </CardContent>
    </Card>
  );
}
