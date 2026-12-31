import UpcomingEventsWidget from "@/components/dashboard/upcoming-events-widget";
import UpcomingFixturesWidget from "@/components/dashboard/upcoming-fixtures-widget";
import TeamStatsWidget from "@/components/dashboard/team-stats-widget";
import MatchResultsWidget from "@/components/dashboard/match-results-widget";
import RecentMessagesWidget from "@/components/dashboard/recent-messages-widget";
import FeesWidget from "@/components/dashboard/fees-widget";
import RegistrationActionsWidget from "@/components/dashboard/registration-actions-widget";
import MembershipWidget from "@/components/dashboard/membership-widget";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";

export default function Dashboard() {
  const { user, hasRole } = useAuth();
  const [, setLocation] = useLocation();
  const financeOnly = hasRole("finance") && !hasRole("coach") && !hasRole("parent") && !hasRole("admin") && !hasRole("clubManager") && !hasRole("secretary") && !hasRole("director") && !hasRole("welfareOfficer") && !hasRole("headCoach");

  useEffect(() => {
    if (financeOnly) setLocation("/administration");
  }, [financeOnly, setLocation]);

  if (financeOnly) {
    return <p className="text-muted-foreground">Opening the administration dashboard…</p>;
  }

  return (
    <div className="space-y-6" data-testid="dashboard">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold" data-testid="heading-dashboard">Dashboard</h1>
      </div>

      <RegistrationActionsWidget />
      <MembershipWidget />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <UpcomingEventsWidget />
        <UpcomingFixturesWidget />
        <FeesWidget />
        <TeamStatsWidget />
        <MatchResultsWidget />
        <RecentMessagesWidget />
      </div>
    </div>
  );
}
