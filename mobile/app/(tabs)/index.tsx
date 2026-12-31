import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
} from "react-native";
import { useState, useMemo, memo } from "react";
import { useUser } from "@/context/UserContext";
import { useQuery } from "@tanstack/react-query";
import { refreshAllVisibleData } from "@/lib/queryKeys";
import { API_BASE_URL } from "@/lib/config";
import { UpcomingEventsWidget } from "@/components/widgets/UpcomingEventsWidget";
import { UpcomingFixturesWidget } from "@/components/widgets/UpcomingFixturesWidget";
import { RecentResultsWidget } from "@/components/widgets/RecentResultsWidget";
import { TeamPostsWidget } from "@/components/widgets/TeamPostsWidget";

function Dashboard() {
  const { user } = useUser();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshAllVisibleData();
    setRefreshing(false);
  };

  // Fetch all events (same cache/key as the Events tab) - filtered down to "upcoming" below,
  // so this widget and the Events tab always agree on what exists instead of drifting apart.
  const { data: eventsResponse } = useQuery({
    queryKey: ["/api/events/all-session"],
    queryFn: async () => {
      const response = await fetch(
        `${API_BASE_URL}/api/events/all-session`,
        {
          credentials: "include",
        },
      );
      return response.json();
    },
    enabled: !!user,
  });

  // Fetch user's players (for parent role) - load instantly from cache
  const { data: playersResponse } = useQuery({
    queryKey: ["/api/players/parent", user?.id],
    queryFn: async () => {
      const response = await fetch(
        `${API_BASE_URL}/api/players/parent/${user?.id}`,
        {
          credentials: "include",
        },
      );
      return response.json();
    },
    enabled: !!user && user?.roles?.includes("parent"),
  });

  // Fetch match results - load instantly from cache
  const { data: matchResultsResponse } = useQuery({
    queryKey: ["/api/match-results-session"],
    queryFn: async () => {
      const response = await fetch(
        `${API_BASE_URL}/api/match-results-session`,
        {
          credentials: "include",
        },
      );
      return response.json();
    },
    enabled: !!user,
  });

  // Fetch teams for team name resolution - load instantly from cache
  const { data: teamsResponse } = useQuery({
    queryKey: ["/api/teams/club", user?.clubId],
    queryFn: async () => {
      const response = await fetch(
        `${API_BASE_URL}/api/teams/club/${user?.clubId}`,
        {
          credentials: "include",
        },
      );
      return response.json();
    },
    enabled: !!user?.clubId,
  });

  const { data: messagesResponse } = useQuery({
    queryKey: ["/api/messages/feed"],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/messages/feed?scope=all`, {
        credentials: "include",
      });
      return response.json();
    },
    enabled: !!user,
  });

  // Memoize relevant team IDs to avoid recalculation
  const relevantTeamIds = useMemo(() => {
    const teamIds = new Set<string>();
    if (user?.roles?.includes("coach") && user?.teamIds?.length) {
      user.teamIds.forEach((teamId: string) => teamIds.add(teamId));
    }
    if (user?.roles?.includes("parent") && playersResponse?.players) {
      playersResponse.players.forEach((player: any) => {
        if (player.teamId) teamIds.add(player.teamId);
      });
    }
    return teamIds;
  }, [user?.roles, user?.teamIds, playersResponse?.players]);

  // Memoize filtered events - prevents recalculation on every render
  const upcomingEvents = useMemo(() => {
    if (!eventsResponse?.events) return [];
    const now = Date.now();
    let events = eventsResponse.events.filter(
      (event: any) => event.type !== "match" && event.type !== "friendly" && new Date(event.startTime).getTime() >= now,
    );
    if (relevantTeamIds.size > 0) {
      events = events.filter((event: any) => !event.teamId || relevantTeamIds.has(event.teamId));
    }
    events.sort((a: any, b: any) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    return events.slice(0, 3);
  }, [eventsResponse?.events, relevantTeamIds]);

  // Memoize filtered fixtures
  const upcomingFixtures = useMemo(() => {
    if (!eventsResponse?.events) return [];
    const now = Date.now();
    let fixtures = eventsResponse.events.filter(
      (event: any) => (event.type === "match" || event.type === "friendly") && new Date(event.startTime).getTime() >= now,
    );
    if (relevantTeamIds.size > 0) {
      fixtures = fixtures.filter((event: any) => !event.teamId || relevantTeamIds.has(event.teamId));
    }
    fixtures.sort((a: any, b: any) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    return fixtures.slice(0, 3);
  }, [eventsResponse?.events, relevantTeamIds]);

  // Memoize recent results
  const recentResults = useMemo(() => {
    if (!matchResultsResponse?.matchResults || relevantTeamIds.size === 0) return [];
    const filteredResults = matchResultsResponse.matchResults.filter((result: any) =>
      relevantTeamIds.has(result.teamId),
    );
    return filteredResults.slice(0, 3);
  }, [matchResultsResponse?.matchResults, relevantTeamIds]);

  const teamPosts = useMemo(() => {
    const messages = messagesResponse?.messages || [];
    return messages.slice(0, 3).map((message: any) => ({
      id: message.id,
      title: message.title,
      content: message.body || "",
      authorName: message.senderName,
      createdAt: message.sentAt || message.createdAt,
    }));
  }, [messagesResponse?.messages]);

  // Memoize teams array
  const teams = useMemo(() => teamsResponse?.teams || [], [teamsResponse?.teams]);

  return (
    <ScrollView 
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.content}>
        <Text style={styles.greeting}>Welcome, {user?.firstName}!</Text>

        <UpcomingEventsWidget events={upcomingEvents} teams={teams} />
        <UpcomingFixturesWidget fixtures={upcomingFixtures} teams={teams} />
        <RecentResultsWidget results={recentResults} teams={teams} />
        <TeamPostsWidget posts={teamPosts} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#fff",
  },
  content: {
    padding: 20,
  },
  greeting: {
    fontSize: 28,
    fontWeight: "bold",
    marginBottom: 20,
  },
});

// Memoize to prevent unnecessary re-renders on tab switch
export default memo(Dashboard);
