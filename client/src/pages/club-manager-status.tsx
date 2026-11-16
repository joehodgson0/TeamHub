import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CheckCircle2, Clock3, FileText, XCircle } from "lucide-react";

interface Application {
  id: string | number;
  requestedClubName?: string;
  requestedClubId?: string | number | null;
  requestNewClub?: boolean;
  status: "pending" | "approved" | "rejected" | string;
  reviewNote?: string | null;
  createdAt?: string;
}

function getApplications(value: any): Application[] {
  if (Array.isArray(value)) return value;
  return value?.applications ?? value?.data ?? [];
}

export default function ClubManagerStatus() {
  const query = useQuery({ queryKey: ["/api/club-manager/applications/mine"] });
  const applications = getApplications(query.data);
  const iconMap = {
    pending: <Clock3 className="h-7 w-7" />,
    approved: <CheckCircle2 className="h-7 w-7" />,
    rejected: <XCircle className="h-7 w-7" />,
  };
  return (
    <div className="page-enter mx-auto max-w-3xl space-y-7 pb-10">
      <div className="border-b border-border pb-6">
        <p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Application tracking</p>
        <h1 className="text-3xl font-extrabold sm:text-4xl">Manager access status</h1>
        <p className="mt-2 text-muted-foreground">Your application decisions and review notes appear here.</p>
      </div>
      {query.isLoading ? <div className="space-y-3" aria-label="Loading applications"><div className="h-32 animate-pulse rounded-xl bg-muted" /><div className="h-32 animate-pulse rounded-xl bg-muted" /></div> : query.isError ? <Card><CardContent className="space-y-3 py-10 text-center"><p role="alert" className="text-muted-foreground">We couldn't retrieve your applications.</p><Button variant="outline" onClick={() => query.refetch()}>Retry</Button></CardContent></Card> : applications.length === 0 ? (
        <Card className="border-dashed"><CardContent className="py-14 text-center"><FileText className="mx-auto mb-4 h-9 w-9 text-primary" /><h2 className="text-lg font-bold">No application yet</h2><p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Apply for manager access to a club and track its review here.</p><Link href="/club-manager/apply" className="mt-5 inline-flex rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">Start an application</Link></CardContent></Card>
      ) : (
        <div className="space-y-4">
          {applications.map((app) => {
            const status = ["approved", "rejected"].includes(app.status) ? app.status as "approved" | "rejected" : "pending";
            const color = status === "approved" ? "text-primary bg-primary/10" : status === "rejected" ? "text-destructive bg-destructive/10" : "text-amber-800 bg-amber-100";
            return <Card key={app.id} className="overflow-hidden"><div className={`h-1 ${status === "approved" ? "bg-primary" : status === "rejected" ? "bg-destructive" : "bg-amber-500"}`} /><CardContent className="p-5 sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-muted-foreground">{app.requestNewClub ? "New club request" : "Existing club request"}</p><h2 className="mt-1 text-xl font-bold">{app.requestedClubName || `Club #${app.requestedClubId}`}</h2><p className="mt-1 text-sm text-muted-foreground">{app.createdAt ? `Submitted ${new Date(app.createdAt).toLocaleDateString()}` : "Application submitted"}</p></div><span className={`inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold capitalize ${color}`}>{iconMap[status]}{status}</span></div>{app.reviewNote && <div className="mt-5 rounded-lg bg-muted/70 p-4"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Review note</p><p className="mt-1 text-sm">{app.reviewNote}</p></div>}{status === "approved" && <p className="mt-4 text-sm font-medium text-primary">Manager access is approved. Your club controls are now available.</p>}</CardContent></Card>;
          })}
        </div>
      )}
      <Link href="/club-manager/apply" className="inline-flex rounded-md border border-input bg-background px-4 py-2 text-sm font-semibold hover:bg-muted">New application</Link>
    </div>
  );
}
