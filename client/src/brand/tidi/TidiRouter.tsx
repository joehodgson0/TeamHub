import { useEffect } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { productName } from "@/brand/product";
import AppLayout from "@/components/layout/app-layout";
import Dashboard from "@/pages/dashboard";
import Club from "@/pages/club";
import Team from "@/pages/team";
import Events from "@/pages/events";
import Fees from "@/pages/fees";
import Payments from "@/pages/payments";
import PaymentSuccess from "@/pages/payment-success";
import Dependents from "@/pages/dependents";
import MessagesPage from "@/pages/messages";
import Settings from "@/pages/settings";
import AddDependent from "@/pages/add-dependent";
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
import NotFound from "@/pages/not-found";
import RoleSelection from "@/pages/auth/role-selection";
import Register from "@/pages/auth/register";
import Login from "@/pages/auth/login";
import ForgotPassword from "@/pages/auth/forgot-password";
import ResetPassword from "@/pages/auth/reset-password";
import { programmeBySlug } from "./content";
import {
  AboutPage,
  AssociatedClubsPage,
  ContactPage,
  HomePage,
  MarketingLayout,
  MarketingNotFound,
  MerchandisePage,
  ProgrammePage,
  StorePage,
  TidiIdPage,
  TidificationPage,
} from "./pages";
import { FeaturesPage } from "./features-page";

const marketingPaths = new Set([
  "/home",
  "/features",
  "/about-tidi",
  "/tidi-id",
  "/tidification",
  "/tidi-clinic",
  "/tidi-fitness",
  "/tidi-soccer-school",
  "/tidi-futsal",
  "/tidi-technical",
  "/fitness",
  "/technical",
  "/contact",
  "/contact-us",
  "/merchandise",
  "/associated-clubs",
  "/store",
]);

function ProgrammeRoute({ slug }: { slug: string }) {
  const programme = programmeBySlug(slug);
  if (!programme) return <MarketingNotFound />;
  return <ProgrammePage programme={programme} />;
}

function MarketingSwitch() {
  return (
    <MarketingLayout>
      <Switch>
        <Route path="/" component={HomePage} />
        <Route path="/home" component={HomePage} />
        <Route path="/features" component={FeaturesPage} />
        <Route path="/about-tidi" component={AboutPage} />
        <Route path="/tidi-id" component={TidiIdPage} />
        <Route path="/tidification" component={TidificationPage} />
        <Route path="/tidi-clinic">{() => <ProgrammeRoute slug="tidi-clinic" />}</Route>
        <Route path="/tidi-soccer-school">{() => <ProgrammeRoute slug="tidi-soccer-school" />}</Route>
        <Route path="/tidi-fitness">{() => <ProgrammeRoute slug="tidi-fitness" />}</Route>
        <Route path="/fitness">{() => <ProgrammeRoute slug="fitness" />}</Route>
        <Route path="/tidi-futsal">{() => <ProgrammeRoute slug="tidi-futsal" />}</Route>
        <Route path="/tidi-technical">{() => <ProgrammeRoute slug="tidi-technical" />}</Route>
        <Route path="/technical">{() => <ProgrammeRoute slug="technical" />}</Route>
        <Route path="/contact" component={ContactPage} />
        <Route path="/contact-us" component={ContactPage} />
        <Route path="/merchandise" component={MerchandisePage} />
        <Route path="/associated-clubs" component={AssociatedClubsPage} />
        <Route path="/store" component={StorePage} />
        <Route path="/register" component={Register} />
        <Route path="/login" component={Login} />
        <Route path="/forgot-password" component={ForgotPassword} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route path="/team-invite" component={TeamInvite} />
        <Route path="/club-manager/apply" component={ClubManagerApply} />
        <Route component={MarketingNotFound} />
      </Switch>
    </MarketingLayout>
  );
}

function MemberSwitch() {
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
        <Route path="/posts">{() => <Redirect to="/messages" />}</Route>
        <Route path="/messages" component={MessagesPage} />
        <Route path="/settings" component={Settings} />
        <Route path="/login">{() => <Redirect to="/dashboard" />}</Route>
        <Route path="/register">{() => <Redirect to="/dashboard" />}</Route>
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

export default function TidiRouter() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const [location, setLocation] = useLocation();
  const managerApplicationsQuery = useQuery<{ applications?: Array<{ status: string }> }>({
    queryKey: ["/api/club-manager/applications/mine"],
    enabled: !!isAuthenticated && !!user && (!user.roles || user.roles.length === 0),
    retry: false,
  });

  useEffect(() => {
    const pendingTeamInvite = localStorage.getItem("pendingTeamInvite");
    if (isAuthenticated && pendingTeamInvite && location !== "/team-invite") {
      localStorage.removeItem("pendingTeamInvite");
      setLocation(`/team-invite?token=${encodeURIComponent(pendingTeamInvite)}`);
    }
  }, [isAuthenticated, location, setLocation]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Loading {productName}...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <MarketingSwitch />;
  }

  if (location === "/team-invite") {
    return (
      <MarketingLayout>
        <TeamInvite />
      </MarketingLayout>
    );
  }

  if (user && (!user.roles || user.roles.length === 0)) {
    if (managerApplicationsQuery.isLoading) {
      return <div className="flex min-h-screen items-center justify-center"><p className="text-muted-foreground">Checking your club access…</p></div>;
    }
    if ((managerApplicationsQuery.data?.applications?.length ?? 0) > 0) {
      return <AppLayout><ClubManagerStatus /></AppLayout>;
    }
    return <RoleSelection />;
  }

  if (location === "/add-dependent") {
    return <AddDependent />;
  }

  if (location === "/" || marketingPaths.has(location)) {
    return location === "/" ? <MemberSwitch /> : (
      <MarketingLayout>
        <Switch>
          <Route path="/home" component={HomePage} />
          <Route path="/features" component={FeaturesPage} />
          <Route path="/about-tidi" component={AboutPage} />
          <Route path="/tidi-id" component={TidiIdPage} />
          <Route path="/tidification" component={TidificationPage} />
          <Route path="/tidi-clinic">{() => <ProgrammeRoute slug="tidi-clinic" />}</Route>
          <Route path="/tidi-soccer-school">{() => <ProgrammeRoute slug="tidi-soccer-school" />}</Route>
          <Route path="/tidi-fitness">{() => <ProgrammeRoute slug="tidi-fitness" />}</Route>
          <Route path="/fitness">{() => <ProgrammeRoute slug="fitness" />}</Route>
          <Route path="/tidi-futsal">{() => <ProgrammeRoute slug="tidi-futsal" />}</Route>
          <Route path="/tidi-technical">{() => <ProgrammeRoute slug="tidi-technical" />}</Route>
          <Route path="/technical">{() => <ProgrammeRoute slug="technical" />}</Route>
          <Route path="/contact" component={ContactPage} />
          <Route path="/contact-us" component={ContactPage} />
          <Route path="/merchandise" component={MerchandisePage} />
          <Route path="/associated-clubs" component={AssociatedClubsPage} />
          <Route path="/store" component={StorePage} />
          <Route component={MarketingNotFound} />
        </Switch>
      </MarketingLayout>
    );
  }

  return <MemberSwitch />;
}
