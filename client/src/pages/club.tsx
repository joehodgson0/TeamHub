import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Building, Check, Plus, RotateCw, ShieldCheck, X } from "lucide-react";
import CreateClubModal from "@/components/modals/create-club-modal";
import type { Club } from "@shared/schema";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { productName } from "@/brand/product";
import { Link } from "wouter";

export default function Club() {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [commissionDraft, setCommissionDraft] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { isAdmin } = useAuth();

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; clubs: Club[] }>({
    queryKey: ["/api/clubs"],
    retry: false,
  });

  const clubs = data?.clubs ?? [];
  const applicationsQuery = useQuery<any>({
    queryKey: ["/api/admin/club-manager/applications"],
    enabled: isAdmin,
  });
  const applications: any[] = Array.isArray(applicationsQuery.data) ? applicationsQuery.data : applicationsQuery.data?.applications ?? applicationsQuery.data?.data ?? [];
  const reviewMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string | number; status: "approved" | "rejected" }) => {
      const response = await apiRequest("POST", `/api/admin/club-manager/applications/${id}/review`, {
        decision: status === "approved" ? "approve" : "reject",
        decisionNote: notes[String(id)] || "",
      });
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/club-manager/applications"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs"] });
    },
  });
  const commissionMutation = useMutation({
    mutationFn: async ({ id, bps }: { id: string | number; bps: number }) => {
      const response = await apiRequest("PATCH", `/api/clubs/${id}/platform-commission`, { platformFeeBps: bps });
      return response.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/clubs"] }),
  });

  return (
    <div className="page-enter space-y-7 pb-8" data-testid="club-page">
      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Club operations</p><h1 className="text-3xl font-extrabold" data-testid="heading-club">Club Admin</h1><p className="mt-1 text-muted-foreground">Keep club access and payment terms under control.</p></div>
        <Button onClick={() => setShowCreateModal(true)}><Plus className="mr-2 h-4 w-4" />Create Club</Button>
      </div>

      {isAdmin && <section className="space-y-4">
        <div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">Manager applications</h2><p className="text-sm text-muted-foreground">Review requests before granting club controls.</p></div><Link href="/club-manager/status" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">My application status</Link></div>
        {applicationsQuery.isLoading ? <div className="h-28 animate-pulse rounded-xl bg-muted" /> : applicationsQuery.isError ? <Card><CardContent className="flex items-center justify-between gap-3 py-5 text-sm"><span role="alert">Applications could not be loaded.</span><Button size="sm" variant="outline" onClick={() => applicationsQuery.refetch()}><RotateCw className="mr-2 h-4 w-4" />Retry</Button></CardContent></Card> : applications.length === 0 ? <Card className="border-dashed"><CardContent className="py-7 text-sm text-muted-foreground">There are no manager applications to review.</CardContent></Card> : <div className="space-y-3">{applications.map((app) => <Card key={app.id}><CardContent className="grid gap-5 p-5 lg:grid-cols-[1fr_1.1fr]"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">{app.applicantName || "Applicant"}</h3><Badge variant="secondary" className="capitalize">{app.status || "pending"}</Badge></div>{app.email && <p className="mt-1 text-sm text-muted-foreground">{app.email}</p>}<p className="mt-1 text-sm text-muted-foreground">{app.requestNewClub ? "New club request" : "Existing club"} · {app.requestedClubName || `Club #${app.requestedClubId}`}</p>{app.createdAt && <p className="mt-2 text-xs text-muted-foreground">Submitted {new Date(app.createdAt).toLocaleDateString()}</p>}<Label className="mt-4 block text-xs" htmlFor={`review-note-${app.id}`}>Review note</Label><Input id={`review-note-${app.id}`} value={notes[String(app.id)] ?? app.reviewNote ?? ""} onChange={(e) => setNotes((prev) => ({ ...prev, [String(app.id)]: e.target.value }))} placeholder="Optional note for the applicant" /></div><div className="flex flex-col justify-between gap-4"><div className="flex items-start gap-3 rounded-lg bg-muted/50 p-4"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><p className="text-sm text-muted-foreground">Approving grants manager access to the requested club. Rejecting records the decision and optional note.</p></div>{app.status === "pending" && <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={reviewMutation.isPending} onClick={() => reviewMutation.mutate({ id: app.id, status: "rejected" })}><X className="mr-2 h-4 w-4" />Reject</Button><Button disabled={reviewMutation.isPending} onClick={() => reviewMutation.mutate({ id: app.id, status: "approved" })}><Check className="mr-2 h-4 w-4" />Approve</Button></div>}</div></CardContent></Card>)}</div>}
        {reviewMutation.isError && <p role="alert" className="text-sm text-destructive">{reviewMutation.error.message}</p>}
      </section>}

      {isLoading ? (
        <div className="space-y-3" aria-label="Loading clubs"><div className="h-24 animate-pulse rounded-xl bg-muted" /><div className="h-24 animate-pulse rounded-xl bg-muted" /></div>
      ) : isError ? (
        <Card><CardContent className="flex flex-col items-start justify-between gap-3 py-5 sm:flex-row sm:items-center"><p role="alert" className="text-sm text-destructive">Club information could not be loaded.</p><Button variant="outline" size="sm" onClick={() => refetch()}><RotateCw className="mr-2 h-4 w-4" />Retry</Button></CardContent></Card>
      ) : clubs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <Building className="w-12 h-12 mx-auto text-muted-foreground opacity-40" />
            <p className="text-muted-foreground">No clubs yet. Create the first one.</p>
          </CardContent>
        </Card>
      ) : (
        <section className="space-y-3">
           <div><h2 className="text-xl font-bold">Your clubs</h2><p className="text-sm text-muted-foreground">Set each club’s commission from 0% to 100%. Clubs pay Stripe processing fees; {productName} receives only its configured commission.</p></div>
          {clubs.map((club) => (
            <Card key={club.id} className="overflow-hidden">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-base">
                  <span>{club.name}</span>
                  <Badge variant="secondary" className="font-mono tracking-wider">{club.code}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 text-sm sm:flex-row sm:items-end sm:justify-between">
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
                  {club.established && <span>Est. {club.established}</span>}
                  <span>{club.totalTeams} team{club.totalTeams !== 1 ? "s" : ""}</span>
                  <span>{club.totalPlayers} player{club.totalPlayers !== 1 ? "s" : ""}</span>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                   <div className="space-y-1"><Label htmlFor={`commission-${club.id}`} className="text-xs">Platform commission (%)</Label><Input id={`commission-${club.id}`} inputMode="decimal" className="w-32" value={commissionDraft[String(club.id)] ?? (typeof (club as any).platformFeeBps === "number" ? ((club as any).platformFeeBps / 100).toFixed(2) : "0.00")} onChange={(e) => setCommissionDraft((prev) => ({ ...prev, [String(club.id)]: e.target.value }))} placeholder="0.00" /></div>
                  <Button size="sm" variant="outline" disabled={commissionMutation.isPending || commissionDraft[String(club.id)] === undefined} onClick={() => {
                    const percentage = Number(commissionDraft[String(club.id)]);
                    if (Number.isFinite(percentage) && percentage >= 0 && percentage <= 100) commissionMutation.mutate({ id: club.id, bps: Math.round(percentage * 100) });
                  }}>Save commission</Button>
                </div>
              </CardContent>
            </Card>
          ))}
          {commissionMutation.isError && <p role="alert" className="text-sm text-destructive">{commissionMutation.error.message}</p>}
        </section>
      )}

      <CreateClubModal open={showCreateModal} onOpenChange={setShowCreateModal} />
    </div>
  );
}

