import { useAuth } from "@/hooks/use-auth";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar, Trophy, MapPin, Clock, Users } from "lucide-react";
import { format } from "date-fns";
import { getEventMeetTime } from "@shared/event-duration";
import { getRosterAvailabilityCount } from "@shared/event-availability-count";
import { getUnplayedMatchOutcomeLabel, isUnplayedMatchOutcome } from "@shared/event-outcome";
import { LocationMapLinks } from "@/components/events/location-map-links";

function FixtureAvailability({ fixture }: { fixture: any }) {
  const { data, isLoading, isError } = useQuery<{ success: boolean; players: { id: string }[] }>({
    queryKey: ["/api/events", fixture.id, "roster"],
    enabled: !!fixture.id && !isUnplayedMatchOutcome(fixture.result),
    staleTime: 0,
    refetchOnMount: "always",
  });

  if (isUnplayedMatchOutcome(fixture.result)) {
    return <span className="font-medium text-muted-foreground">{getUnplayedMatchOutcomeLabel(fixture.result)}</span>;
  }
  if (isLoading) return <span>Loading availability...</span>;
  if (isError || !data?.success || !Array.isArray(data.players)) return <span>Availability unavailable</span>;

  const { confirmed, total } = getRosterAvailabilityCount(data.players, fixture.availability);
  if (total === 0) return <span>No players on team</span>;
  return <span data-testid={`fixture-availability-${fixture.id}`}>{confirmed}/{total} available</span>;
}

export default function UpcomingFixturesWidget() {
  const { user } = useAuth();

  // Fetch upcoming events
  const { data: eventsResponse } = useQuery<{ success: boolean; events: any[] }>({
    queryKey: ['/api/events/upcoming-session'],
    enabled: !!user,
  });
  
  // Fetch user's teams for filtering and team name resolution
  const { data: teamsResponse } = useQuery<{ success: boolean; teams: any[] }>({
    queryKey: ['/api/teams/club', user?.clubId],
    enabled: !!user?.clubId,
  });
  
  // Fetch user's players for filtering
  const { data: playersResponse } = useQuery<{ success: boolean; players: any[] }>({
    queryKey: ['/api/players/parent', user?.id],
    enabled: !!user && user?.roles.includes('parent'),
  });

  // Fetch match results to exclude fixtures with results
  const { data: matchResultsResponse } = useQuery<{ success: boolean; matchResults: any[] }>({
    queryKey: ['/api/match-results-session'],
    enabled: !!user,
  });
  
  const getUpcomingFixtures = () => {
    if (!user || !eventsResponse?.events) return [];

    let events = eventsResponse.events.map(event => ({
      ...event,
      startTime: new Date(event.startTime),
      endTime: new Date(event.endTime)
    }));
    
    // Filter to only show fixtures (matches and tournaments only)
    events = events.filter(event => event.type === "match" || event.type === "tournament");
    
    // Filter out fixtures that already have match results
    if (matchResultsResponse?.matchResults) {
      const fixturesWithResults = new Set(
        matchResultsResponse.matchResults.map((result: any) => result.fixtureId)
      );
      events = events.filter(event => !fixturesWithResults.has(event.id));
    }
    
    // The backend filters appropriately, but we need to ensure proper team visibility
    // Show fixtures for both coached teams and teams where user has dependents
    let allowedTeamIds: string[] = [];
    
    if (user.roles.includes("coach") && user.teamIds) {
      // Add teams the user coaches
      allowedTeamIds.push(...user.teamIds);
    }
    
    if (user.roles.includes("parent") && playersResponse?.players) {
      // Add teams where user has dependents
      const parentTeamIds = playersResponse.players.map(player => player.teamId);
      allowedTeamIds.push(...parentTeamIds);
    }
    
    // Remove duplicates and filter events
    allowedTeamIds = [...new Set(allowedTeamIds)];
    if (allowedTeamIds.length > 0) {
      events = events.filter(event => !event.teamId || allowedTeamIds.includes(event.teamId));
    }

    return events.slice(0, 2); // Show only next 2 fixtures
  };

  const upcomingFixtures = getUpcomingFixtures();

  const getTeamName = (teamId: string) => {
    if (!teamsResponse?.teams) return "Unknown Team";
    const team = teamsResponse.teams.find((team: any) => team.id === teamId);
    return team ? team.name : "Unknown Team";
  };

  const formatFixtureTime = (date: Date) => {
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);

    if (date.toDateString() === now.toDateString()) {
      return `Today, ${format(date, "h:mm a")}`;
    } else if (date.toDateString() === tomorrow.toDateString()) {
      return `Tomorrow, ${format(date, "h:mm a")}`;
    } else {
      return format(date, "MMM d, h:mm a");
    }
  };

  const getFixtureTypeColor = (type: string, friendly: boolean = false) => {
    if (type === "match") {
      return friendly 
        ? "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300" 
        : "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300";
    }
    if (type === "tournament") {
      return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300";
    }
    return "bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-300";
  };

  const getFixtureDisplayType = (fixture: any) => {
    if (fixture.type === "match") {
      return fixture.friendly ? "Friendly" : "Match";
    }
    return fixture.type.charAt(0).toUpperCase() + fixture.type.slice(1);
  };

  return (
    <Card data-testid="widget-upcoming-fixtures">
      <CardHeader>
        <CardTitle className="flex items-center space-x-2">
          <Trophy className="w-5 h-5 text-primary" />
          <span>Upcoming Fixtures</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {upcomingFixtures.length === 0 ? (
            <div className="text-center py-6 text-muted-foreground">
              <Trophy className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">No upcoming fixtures</p>
            </div>
          ) : (
            upcomingFixtures.map((fixture) => {
              return (
                <div
                  key={fixture.id}
                  className="border border-border rounded-lg p-4 space-y-3"
                  data-testid={`fixture-${fixture.id}`}
                >
                  {/* Header with type and name */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Badge className={getFixtureTypeColor(fixture.type, fixture.friendly)} data-testid={`fixture-type-${fixture.id}`}>
                        {getFixtureDisplayType(fixture)}
                      </Badge>
                      <h4 className="font-medium text-sm" data-testid={`fixture-name-${fixture.id}`}>
                        {fixture.name}
                      </h4>
                    </div>
                  </div>

                  {/* Team */}
                  {fixture.teamId && (
                    <div className="flex items-center space-x-2 text-sm">
                      <span className="text-muted-foreground">Team:</span>
                      <span className="font-medium text-primary" data-testid={`fixture-team-${fixture.id}`}>
                        {getTeamName(fixture.teamId)}
                      </span>
                    </div>
                  )}

                  {/* Opponent */}
                  {fixture.opponent && (
                    <div className="flex items-center space-x-2 text-sm">
                      <span className="text-muted-foreground">vs</span>
                      <span className="font-medium" data-testid={`fixture-opponent-${fixture.id}`}>
                        {fixture.opponent}
                      </span>
                    </div>
                  )}

                  {/* Date, Time and Location */}
                  <div className="space-y-2 text-xs text-muted-foreground">
                    {fixture.meetBeforeMinutes > 0 && (
                      <div className="flex items-center space-x-2 font-medium text-primary">
                        <Clock className="w-3 h-3" />
                        <span className="font-semibold" data-testid={`fixture-meet-time-${fixture.id}`}>
                          Meet-up: {formatFixtureTime(getEventMeetTime(fixture.startTime, fixture.meetBeforeMinutes))}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center space-x-2">
                      <Clock className="w-3 h-3" />
                      <span data-testid={`fixture-datetime-${fixture.id}`}>
                        {fixture.meetBeforeMinutes > 0 ? "Starts: " : ""}{formatFixtureTime(fixture.startTime)}
                      </span>
                    </div>
                    <div className="flex items-start space-x-2">
                      <MapPin className="mt-0.5 w-3 h-3 shrink-0" />
                      <div className="min-w-0">
                        <span data-testid={`fixture-location-${fixture.id}`}>
                          {fixture.location}
                        </span>
                        <LocationMapLinks location={fixture.location} />
                      </div>
                    </div>
                  </div>

                  {/* Player Availability */}
                  <div className="flex items-center justify-between pt-2 border-t border-border">
                    <div className="flex items-center space-x-2 text-xs text-muted-foreground">
                      <Users className="w-3 h-3" />
                       <FixtureAvailability fixture={fixture} />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </CardContent>
    </Card>
  );
}
