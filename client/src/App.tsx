import { lazy, Suspense, useEffect, useState } from "react";
import { Switch, Route } from "wouter";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { productName } from "@/brand/product";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { queryClient } from "./lib/queryClient";
import { useAuth } from "@/hooks/use-auth";

import Landing from "@/pages/landing";
import RoleSelection from "@/pages/auth/role-selection";
import Register from "@/pages/auth/register";
import Login from "@/pages/auth/login";
import ForgotPassword from "@/pages/auth/forgot-password";
import ResetPassword from "@/pages/auth/reset-password";
import AppLayout from "@/components/layout/app-layout";
import Dashboard from "@/pages/dashboard";
import Club from "@/pages/club";
import Team from "@/pages/team";
import Events from "@/pages/events";
import Fees from "@/pages/fees";
import Payments from "@/pages/payments";
import PaymentSuccess from "@/pages/payment-success";
import Dependents from "@/pages/dependents";
import Posts from "@/pages/posts";
import MessagesPage from "@/pages/messages";
import Settings from "@/pages/settings";
import AddDependent from "@/pages/add-dependent";
import NotFound from "@/pages/not-found";
import TeamInvite from "@/pages/team-invite";
import ClubManagerApply from "@/pages/club-manager-apply";
import ClubManagerStatus from "@/pages/club-manager-status";
import RegistrationPage from "@/pages/registration";
import PoliciesPage from "@/pages/policies";
import SquadNumbersPage from "@/pages/squad-numbers";
import MembershipsPage from "@/pages/memberships";
import AdministrationPage from "@/pages/administration";
import StaffPage from "@/pages/staff";
import KitShopPage from "@/pages/kit-shop";
import KitCataloguePage from "@/pages/kit-catalogue";
import KitOrdersPage from "@/pages/kit-orders";

function WebsiteSessionHandoff({ token }: { token: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    window.history.replaceState(
      {},
      document.title,
      `${window.location.pathname}${window.location.search}`,
    );

    let active = true;
    void fetch("/api/auth/session-handoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ token }),
    })
      .then((response) => {
        if (!response.ok) throw new Error("Sign-in handoff failed");
        queryClient.clear();
        window.location.replace("/");
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [token]);

  if (failed) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold">Sign-in could not be completed</h1>
          <p className="mt-2 text-muted-foreground">The sign-in link expired or was already used. Please sign in again.</p>
          <a className="mt-5 inline-block text-primary underline" href="/login">Return to sign in</a>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <p className="text-muted-foreground">Finishing sign-in…</p>
    </main>
  );
}

function Router() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const managerApplicationsQuery = useQuery<{ applications?: Array<{ status: string }> }>({
    queryKey: ["/api/club-manager/applications/mine"],
    enabled: !!isAuthenticated && !!user && (!user.roles || user.roles.length === 0),
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10">
        <div className="text-center space-y-4">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-muted-foreground">Loading {productName}...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Switch>
        <Route path="/" component={Landing} />
        <Route path="/register" component={Register} />
        <Route path="/login" component={Login} />
        <Route path="/forgot-password" component={ForgotPassword} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route path="/team-invite" component={TeamInvite} />
        <Route path="/club-manager/apply" component={ClubManagerApply} />
        <Route component={Landing} />
      </Switch>
    );
  }

  if (window.location.pathname === "/team-invite") {
    return <TeamInvite />;
  }

  const pendingTeamInvite = localStorage.getItem("pendingTeamInvite");
  if (isAuthenticated && pendingTeamInvite && window.location.pathname !== "/team-invite") {
    localStorage.removeItem("pendingTeamInvite");
    window.location.replace(`/team-invite?token=${encodeURIComponent(pendingTeamInvite)}`);
    return null;
  }

  // Show role selection if user has no roles (undefined, null, or empty array)
  if (user && (!user.roles || user.roles.length === 0)) {
    if (managerApplicationsQuery.isLoading) {
      return <div className="min-h-screen flex items-center justify-center"><p className="text-muted-foreground">Checking your club access…</p></div>;
    }
    if ((managerApplicationsQuery.data?.applications?.length ?? 0) > 0) {
      return <AppLayout><ClubManagerStatus /></AppLayout>;
    }
    return <RoleSelection />;
  }

  // New parent registration flow – shown without the main app shell
  if (window.location.pathname === "/add-dependent") {
    return <AddDependent />;
  }

  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/dashboard" component={Dashboard} />
        <Route path="/club" component={Club} />
        <Route path="/club-manager/apply" component={ClubManagerApply} />
        <Route path="/club-manager/status" component={ClubManagerStatus} />
        <Route path="/team" component={Team} />
        <Route path="/events" component={Events} />
        <Route path="/fees" component={Fees} />
        <Route path="/payments" component={Payments} />
        <Route path="/payment-success" component={PaymentSuccess} />
        <Route path="/dependents" component={Dependents} />
        <Route path="/registration/:playerId" component={RegistrationPage} />
        <Route path="/policies" component={PoliciesPage} />
        <Route path="/squad-numbers" component={SquadNumbersPage} />
        <Route path="/memberships" component={MembershipsPage} />
        <Route path="/administration" component={AdministrationPage} />
        <Route path="/staff" component={StaffPage} />
        <Route path="/kit-shop" component={KitShopPage} />
        <Route path="/kit-catalogue" component={KitCataloguePage} />
        <Route path="/kit-orders" component={KitOrdersPage} />
        <Route path="/posts" component={Posts} />
        <Route path="/messages" component={MessagesPage} />
        <Route path="/settings" component={Settings} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

const TidiRouter = import.meta.env.VITE_BRAND === "tidi"
  ? lazy(() => import("@/brand/tidi/TidiRouter"))
  : null;

function App() {
  const handoffToken = typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.hash.slice(1)).get("session_handoff");

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {handoffToken ? (
          <WebsiteSessionHandoff token={handoffToken} />
        ) : (
          <>
            <Toaster />
            {TidiRouter ? (
              <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><p className="text-muted-foreground">Loading {productName}...</p></div>}>
                <TidiRouter />
              </Suspense>
            ) : (
              <Router />
            )}
          </>
        )}
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
