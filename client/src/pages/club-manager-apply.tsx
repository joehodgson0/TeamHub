import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Building2, Check, ChevronRight, Search } from "lucide-react";
import { productName } from "@/brand/product";

interface ClubOption { id: string | number; name: string; code?: string }

export default function ClubManagerApply() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [newClub, setNewClub] = useState(false);
  const [clubSearch, setClubSearch] = useState("");
  const [clubId, setClubId] = useState("");
  const [newClubName, setNewClubName] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const applicantName = user
    ? [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || ""
    : accountName;
  const searchKey = useMemo(() => clubSearch.trim(), [clubSearch]);
  const clubsQuery = useQuery<{ clubs?: ClubOption[]; data?: ClubOption[] } | ClubOption[]>({
    queryKey: ["/api/public/clubs", { search: searchKey }],
    queryFn: async () => {
      const res = await fetch(`/api/public/clubs?search=${encodeURIComponent(searchKey)}`, { credentials: "include" });
      if (!res.ok) throw new Error("Could not load clubs");
      return res.json();
    },
  });
  const clubs = Array.isArray(clubsQuery.data) ? clubsQuery.data : clubsQuery.data?.clubs ?? clubsQuery.data?.data ?? [];
  const selectedClub = clubs.find((club) => String(club.id) === clubId);
  const applyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/club-manager/applications", {
        applicantName,
        email: user ? undefined : accountEmail.trim(),
        password: user ? undefined : accountPassword,
        requestNewClub: newClub,
        requestedClubName: newClub ? newClubName.trim() : selectedClub?.name,
        requestedClubId: newClub ? undefined : clubId,
      });
      return res.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/club-manager/applications/mine"] });
      navigate("/club-manager/status");
    },
  });

  const canSubmit = applicantName.trim().length > 1 &&
    (user || (accountEmail.includes("@") && accountPassword.length >= 10)) &&
    (newClub ? newClubName.trim().length > 1 : !!clubId && !!selectedClub);

  return (
    <div className="page-enter mx-auto max-w-4xl space-y-7 pb-10" data-testid="club-manager-apply">
      <div className="border-b border-border pb-6">
        <p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Club access</p>
        <h1 className="text-3xl font-extrabold sm:text-4xl">Apply to manage a club</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">Tell us which club you look after. An administrator will review your request before manager controls are enabled.</p>
      </div>

      <div className="grid gap-5 md:grid-cols-[.86fr_1.14fr]">
        <div className="space-y-3">
          <button type="button" onClick={() => { setNewClub(false); setClubId(""); }} aria-pressed={!newClub} className={`w-full rounded-xl border p-5 text-left transition-colors ${!newClub ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/50"}`}>
            <span className="flex items-start justify-between">
              <span><Building2 className="mb-4 h-5 w-5 text-primary" /><span className="block font-semibold">An existing club</span><span className="mt-1 block text-sm text-muted-foreground">Request access to a club already on {productName}.</span></span>
              {!newClub && <Check aria-label="Selected" className="h-5 w-5 text-primary" />}
            </span>
          </button>
          <button type="button" onClick={() => { setNewClub(true); setClubId(""); }} aria-pressed={newClub} className={`w-full rounded-xl border p-5 text-left transition-colors ${newClub ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/50"}`}>
            <span className="flex items-start justify-between">
              <span><Building2 className="mb-4 h-5 w-5 text-accent" /><span className="block font-semibold">A new club</span><span className="mt-1 block text-sm text-muted-foreground">Request a new club profile for your organisation.</span></span>
              {newClub && <Check aria-label="Selected" className="h-5 w-5 text-primary" />}
            </span>
          </button>
        </div>

        <Card className="border-border/80 shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl">Application details</CardTitle>
            <CardDescription>
              {user
                ? "Your request is tied to your signed-in account."
                : "Create an account and send your request for administrator review."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                applyMutation.mutate();
              }}
            >
            <div className="space-y-2">
              <Label htmlFor="applicant-name">Full name</Label>
              <Input id="applicant-name" autoComplete="name" value={user ? applicantName : accountName} readOnly={!!user} onChange={(e) => setAccountName(e.target.value)} required />
            </div>
            {!user && <>
              <div className="space-y-2"><Label htmlFor="manager-email">Email</Label><Input id="manager-email" type="email" autoComplete="email" value={accountEmail} onChange={(e) => setAccountEmail(e.target.value)} required /></div>
              <div className="space-y-2"><Label htmlFor="manager-password">Password</Label><Input id="manager-password" type="password" autoComplete="new-password" minLength={10} value={accountPassword} onChange={(e) => setAccountPassword(e.target.value)} required /><p className="text-xs text-muted-foreground">Use at least 10 characters. You can also apply with an existing signed-in account.</p></div>
              <p className="text-xs text-muted-foreground">Already have an account? <Link href="/login" className="font-semibold text-primary underline-offset-4 hover:underline">Sign in first</Link>.</p>
            </>}
            {newClub ? (
              <div className="space-y-2">
                <Label htmlFor="requested-club">Proposed club name</Label>
                <Input id="requested-club" autoComplete="organization" value={newClubName} onChange={(e) => setNewClubName(e.target.value)} placeholder="e.g. Northfield Juniors FC" />
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="club-search">Find your club</Label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id="club-search" className="pl-9" value={clubSearch} onChange={(e) => setClubSearch(e.target.value)} placeholder="Search club name" />
                </div>
                {clubsQuery.isLoading ? <div className="space-y-2 py-2" aria-label="Loading clubs"><div className="h-10 animate-pulse rounded-md bg-muted" /><div className="h-10 animate-pulse rounded-md bg-muted" /></div> : clubsQuery.isError ? <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"><p>Clubs could not be loaded.</p><Button variant="link" className="h-auto p-0 text-destructive" onClick={() => clubsQuery.refetch()}>Try again</Button></div> : clubs.length ? (
                  <div className="max-h-52 overflow-y-auto rounded-lg border border-border" role="radiogroup" aria-label="Select a club">
                    {clubs.map((club) => <button key={club.id} type="button" role="radio" aria-checked={clubId === String(club.id)} onClick={() => setClubId(String(club.id))} className={`flex w-full items-center justify-between border-b border-border px-3 py-3 text-left last:border-0 hover:bg-muted/60 ${clubId === String(club.id) ? "bg-primary/5" : ""}`}><span><span className="block font-medium">{club.name}</span>{club.code && <span className="text-xs text-muted-foreground">{club.code}</span>}</span>{clubId === String(club.id) && <Check className="h-4 w-4 text-primary" />}</button>)}
                  </div>
                ) : <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">No matching clubs. If this is a new club, choose that option instead.</p>}
              </div>
            )}
            {applyMutation.isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{applyMutation.error.message}</p>}
            <Button type="submit" className="w-full" disabled={!canSubmit || applyMutation.isPending}>
              {applyMutation.isPending ? "Sending application…" : "Submit for review"} <ChevronRight className="ml-2 h-4 w-4" />
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">Submitting does not grant access immediately. You can check the decision on your application status page.</p>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
