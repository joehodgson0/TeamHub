import { FormEvent, useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { formatPenceAsGbp } from "@/lib/money";
import { registrationMissingLabel } from "@shared/registration-readiness";
import MembershipReadinessPanel from "@/components/registration/membership-readiness-panel";
import MembershipCheckoutPanel from "@/components/memberships/membership-checkout-panel";

type PlayerRecord = Record<string, any>;

function nextStepHref(playerId: string, missing: string[] | undefined): { href: string; label: string } {
  if (missing?.includes("forms")) return { href: "#registration-forms", label: "Complete player details" };
  if (missing?.includes("required_consent")) return { href: "#registration-consent", label: "Review club policies" };
  if (missing?.includes("payment_schedule")) {
    return { href: "#registration-membership", label: "Choose a membership package" };
  }
  if (missing?.includes("initial_payment")) {
    return { href: "#registration-membership-payment", label: "Pay the first membership instalment" };
  }
  return { href: `/memberships?playerId=${encodeURIComponent(playerId)}`, label: "Review membership" };
}

export default function RegistrationPage() {
  const [, params] = useRoute("/registration/:playerId");
  const playerId = params?.playerId || "";
  const { toast } = useToast();
  const { hasRole, isClubManager, isAdmin } = useAuth();
  const isStaff = hasRole("coach") || hasRole("headCoach") || hasRole("secretary") || hasRole("welfareOfficer") || hasRole("director") || isClubManager || isAdmin;
  const [waiverReason, setWaiverReason] = useState("");
  const registrationQuery = useQuery<any>({
    queryKey: ["/api/registrations", playerId],
    enabled: Boolean(playerId),
  });
  const consentQuery = useQuery<any>({
    queryKey: ["/api/players", playerId, "consent"],
    enabled: Boolean(playerId),
  });
  const player: PlayerRecord | undefined = registrationQuery.data?.player;
  const canViewMedical = Boolean(player && ("doctorName" in player || "doctorPhone" in player || "additionalInformation" in player));
  const canViewContact = Boolean(player && ("emergencyContacts" in player || "streetAddress1" in player || "dateOfBirth" in player));
  const clubId = registrationQuery.data?.registration?.clubId;
  const policiesQuery = useQuery<any>({
    queryKey: ["/api/clubs", clubId, "policies"],
    enabled: Boolean(clubId),
  });
  const membershipsQuery = useQuery<any>({
    queryKey: ["/api/memberships/mine"],
    enabled: hasRole("parent") && Boolean(playerId),
  });

  const [draft, setDraft] = useState({
    firstName: "",
    lastName: "",
    dateOfBirth: "",
    townCity: "",
    countyRegion: "",
    postCode: "",
    country: "United Kingdom",
    doctorName: "",
    doctorPhone: "",
    emergencyFirstName: "",
    emergencyLastName: "",
    emergencyPhone: "",
  });

  useEffect(() => {
    if (!player) return;
    const contact = player.emergencyContacts?.[0] || {};
    setDraft({
      firstName: player.firstName || "",
      lastName: player.lastName || "",
      dateOfBirth: player.dateOfBirth ? String(player.dateOfBirth).slice(0, 10) : "",
      townCity: player.townCity || "",
      countyRegion: player.countyRegion || "",
      postCode: player.postCode || "",
      country: player.country || "United Kingdom",
      doctorName: player.doctorName || "",
      doctorPhone: player.doctorPhone || "",
      emergencyFirstName: contact.firstName || "",
      emergencyLastName: contact.lastName || "",
      emergencyPhone: contact.mobilePhone || "",
    });
  }, [player]);

  const saveDraft = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PUT", `/api/registrations/${playerId}/draft`, {
        firstName: draft.firstName,
        lastName: draft.lastName,
        dateOfBirth: draft.dateOfBirth,
        townCity: draft.townCity,
        countyRegion: draft.countyRegion,
        postCode: draft.postCode,
        country: draft.country,
        doctorName: draft.doctorName,
        doctorPhone: draft.doctorPhone,
        emergencyContacts: [{
          firstName: draft.emergencyFirstName,
          lastName: draft.emergencyLastName,
          mobilePhone: draft.emergencyPhone,
        }],
      });
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Draft saved", description: "You can return to this registration later." });
      await queryClient.invalidateQueries({ queryKey: ["/api/registrations", playerId] });
      await queryClient.invalidateQueries({ queryKey: ["/api/registrations/mine"] });
    },
  });

  const respond = useMutation({
    mutationFn: async ({ policyId, response }: { policyId: string; response: "accepted" | "declined" }) => {
      const result = await apiRequest("POST", `/api/players/${playerId}/consent`, { policyId, response });
      return result.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/players", playerId, "consent"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/consent/outstanding"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/registrations", playerId] });
      await queryClient.invalidateQueries({ queryKey: ["/api/registrations/mine"] });
    },
  });

  const readiness = registrationQuery.data?.readiness;
  const policies = policiesQuery.data?.policies ?? [];
  const responses = consentQuery.data?.responses ?? [];
  const trialExpiresAt = readiness?.trialExpiresAt || registrationQuery.data?.registration?.trialExpiresAt;
  const nextStep = nextStepHref(playerId, readiness?.missing);
  const canPromote = Boolean(readiness?.ready);
  const promote = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/registrations/${playerId}/promote`, {});
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Player promoted", description: "This trialist is now a full member." });
      await queryClient.invalidateQueries({ queryKey: ["/api/registrations", playerId] });
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Promotion blocked", description: error.message }),
  });
  const waive = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/registrations/${playerId}/waiver`, { reason: waiverReason });
      return response.json();
    },
    onSuccess: async () => {
      toast({ title: "Waiver recorded", description: "The initial-payment check is now satisfied." });
      await queryClient.invalidateQueries({ queryKey: ["/api/registrations", playerId] });
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not record waiver", description: error.message }),
  });

  const latestResponse = (policyId: string, version: number) =>
    responses
      .filter((entry: any) => entry.policyId === policyId && entry.version === version)
      .sort((left: any, right: any) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())[0];

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    saveDraft.mutate();
  };

  if (registrationQuery.isLoading) return <p>Loading registration…</p>;
  if (registrationQuery.isError || !player) return <p role="alert">This registration could not be loaded.</p>;

  return (
    <div className="space-y-6" data-testid="registration-page">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Register {player.name}</h1>
          <p className="text-muted-foreground">Save progress at any time. Trialists can attend training while registration is completed.</p>
          {trialExpiresAt && (
            <p className="text-sm mt-1" data-testid="trial-expiry-date">
              Trial expires on {new Date(trialExpiresAt).toLocaleDateString("en-GB")}
            </p>
          )}
        </div>
        <Badge>{registrationQuery.data?.registration?.membershipStatus === "full_member" ? "Full member" : "Trialist"}</Badge>
      </div>

      <Card>
        <CardHeader><CardTitle>Readiness</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>Forms: {readiness?.checks?.forms ? "complete" : "outstanding"}</p>
          <p>Required policies: {readiness?.checks?.requiredConsent ? "accepted" : "outstanding"}</p>
          <p>
            Payment schedule: {readiness?.checks?.paymentSchedule
              ? (readiness?.payment?.packageTitle ? `${readiness.payment.packageTitle} confirmed` : "set up")
              : "outstanding"}
          </p>
          <p>
            Initial payment or waiver: {readiness?.checks?.initialPaymentOrWaiver
              ? "satisfied"
              : `outstanding${typeof readiness?.payment?.pendingBalancePence === "number" ? ` · pending ${formatPenceAsGbp(readiness.payment.pendingBalancePence)}` : ""}`}
          </p>
          {readiness?.missing?.length > 0 && (
            <ul className="list-disc pl-5 text-muted-foreground" data-testid="registration-missing-checks">
              {readiness.missing.map((item: string) => <li key={item}>{registrationMissingLabel(item)}</li>)}
            </ul>
          )}
          <Button asChild variant="outline" size="sm">
            <a href={nextStep.href}>{nextStep.label}</a>
          </Button>
          {(hasRole("coach") || hasRole("headCoach") || isClubManager || isAdmin) && registrationQuery.data?.registration?.membershipStatus === "trialist" && (
            <div className="space-y-3 pt-2" data-testid="staff-registration-actions">
              {(isClubManager || isAdmin) && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    placeholder="Waiver reason"
                    value={waiverReason}
                    onChange={(event) => setWaiverReason(event.target.value)}
                    data-testid="input-registration-waiver"
                  />
                  <Button variant="outline" onClick={() => waive.mutate()} disabled={!waiverReason || waive.isPending}>
                    Record payment waiver
                  </Button>
                </div>
              )}
              <Button
                onClick={() => promote.mutate()}
                disabled={promote.isPending || !canPromote}
                data-testid="button-promote-trialist"
              >
                Promote to full member
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card id="registration-forms">
        <CardHeader><CardTitle>Player, emergency and medical details</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-2" onSubmit={onSubmit}>
            <div><Label htmlFor="firstName">First name</Label><Input id="firstName" value={draft.firstName} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} /></div>
            <div><Label htmlFor="lastName">Last name</Label><Input id="lastName" value={draft.lastName} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} /></div>
            {canViewContact && <div><Label htmlFor="dob">Date of birth</Label><Input id="dob" type="date" value={draft.dateOfBirth} onChange={(e) => setDraft({ ...draft, dateOfBirth: e.target.value })} /></div>}
            {canViewContact && <div><Label htmlFor="town">Town/City</Label><Input id="town" value={draft.townCity} onChange={(e) => setDraft({ ...draft, townCity: e.target.value })} /></div>}
            {canViewContact && <div><Label htmlFor="county">County/Region</Label><Input id="county" value={draft.countyRegion} onChange={(e) => setDraft({ ...draft, countyRegion: e.target.value })} /></div>}
            {canViewContact && <div><Label htmlFor="postcode">Post code</Label><Input id="postcode" value={draft.postCode} onChange={(e) => setDraft({ ...draft, postCode: e.target.value })} /></div>}
            {canViewContact && <div><Label htmlFor="country">Country</Label><Input id="country" value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} /></div>}
            {canViewMedical && (
              <>
                <div><Label htmlFor="doctor">Doctor name</Label><Input id="doctor" data-testid="input-doctor-name" value={draft.doctorName} onChange={(e) => setDraft({ ...draft, doctorName: e.target.value })} /></div>
                <div><Label htmlFor="doctorPhone">Doctor phone</Label><Input id="doctorPhone" value={draft.doctorPhone} onChange={(e) => setDraft({ ...draft, doctorPhone: e.target.value })} /></div>
              </>
            )}
            {canViewContact && <div><Label htmlFor="ecFirst">Emergency contact first name</Label><Input id="ecFirst" data-testid="input-emergency-first" value={draft.emergencyFirstName} onChange={(e) => setDraft({ ...draft, emergencyFirstName: e.target.value })} /></div>}
            {canViewContact && <div><Label htmlFor="ecLast">Emergency contact last name</Label><Input id="ecLast" value={draft.emergencyLastName} onChange={(e) => setDraft({ ...draft, emergencyLastName: e.target.value })} /></div>}
            {canViewContact && <div><Label htmlFor="ecPhone">Emergency contact mobile</Label><Input id="ecPhone" value={draft.emergencyPhone} onChange={(e) => setDraft({ ...draft, emergencyPhone: e.target.value })} /></div>}
            <div className="md:col-span-2">
              <Button type="submit" disabled={saveDraft.isPending}>Save draft</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card id="registration-consent">
        <CardHeader><CardTitle>Club policies and consent</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {policies.length === 0 ? <p className="text-sm text-muted-foreground">This club has not published policies yet.</p> : policies.map((policy: any) => {
            const latest = latestResponse(policy.id, policy.currentVersion);
            const alreadyAccepted = latest?.response === "accepted";
            return (
              <div key={policy.id} className="rounded-lg border p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold">{policy.title}</h3>
                  <Badge variant={policy.required ? "default" : "secondary"}>{policy.required ? "Required" : "Optional"} · v{policy.currentVersion}</Badge>
                </div>
                <Textarea readOnly value={policy.currentBody} />
                <p className="text-sm text-muted-foreground">Latest response: {latest ? `${latest.response} by guardian` : "none for this version"}</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={alreadyAccepted || respond.isPending}
                    onClick={() => respond.mutate({ policyId: policy.id, response: "accepted" })}
                  >
                    {alreadyAccepted ? "Accepted" : "Accept"}
                  </Button>
                  {!policy.required && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={latest?.response === "declined" || respond.isPending}
                      onClick={() => respond.mutate({ policyId: policy.id, response: "declined" })}
                    >
                      {latest?.response === "declined" ? "Declined" : "Decline"}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div id="registration-membership">
        {hasRole("parent") ? (
          <MembershipReadinessPanel playerId={playerId} payment={readiness?.payment} />
        ) : (
          <Card>
            <CardHeader><CardTitle>Payment schedule</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-2">
              <p>{readiness?.payment?.packageTitle || "No membership package selected yet."}</p>
              {(readiness?.payment?.schedule ?? []).map((item: any) => (
                <p key={item.id}>{item.description}: {formatPenceAsGbp(item.amountPence)} · {item.status}</p>
              ))}
              {readiness?.payment?.source === "legacy_fees" && (
                <Button asChild variant="outline" size="sm"><Link href="/fees">Open fees</Link></Button>
              )}
            </CardContent>
          </Card>
        )}
      </div>
      {hasRole("parent") && (
        <div id="registration-membership-payment">
          {(() => {
            const child = membershipsQuery.data?.dashboard?.children?.find((row: any) => row.playerId === playerId);
            return child?.subscription ? (
              <MembershipCheckoutPanel playerId={playerId} clubId={child.clubId || clubId} subscription={child.subscription} />
            ) : null;
          })()}
        </div>
      )}
    </div>
  );
}
