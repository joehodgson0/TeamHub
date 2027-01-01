import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Calendar, Plus, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import CreateClubEventModal from "@/components/modals/create-club-event-modal";
import { isClubWideEvent } from "@shared/club-event";

function eventTitle(event: any) {
  if (event.name) return event.name;
  if (event.type === "match" && event.opponent) return `vs ${event.opponent}`;
  if (event.type === "training") return "Training Session";
  if (event.type === "tournament") return "Tournament";
  if (event.type === "social") return "Social Event";
  return "Event";
}

export default function ClubCalendar() {
  const { user, isClubManager } = useAuth();
  const { toast } = useToast();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const clubId = user?.activeClubId || user?.clubId;

  const { data, isLoading } = useQuery<{ success: boolean; events: any[] }>({
    queryKey: ["/api/clubs", clubId, "calendar"],
    enabled: !!clubId,
    refetchOnMount: "always",
  });

  const { data: teamsResponse } = useQuery<{ success: boolean; teams: any[] }>({
    queryKey: ["/api/teams/club", clubId],
    enabled: !!clubId,
  });

  const deleteMutation = useMutation({
    mutationFn: async (eventId: string) => {
      const response = await apiRequest("DELETE", `/api/events/${eventId}`);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "calendar"] });
      queryClient.invalidateQueries({ queryKey: ["/api/events/all-session"] });
      queryClient.invalidateQueries({ queryKey: ["/api/events/upcoming-session"] });
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not delete event", description: error.message }),
  });

  const now = new Date();
  const events = (data?.events || [])
    .map((event) => ({ ...event, startTime: new Date(event.startTime), endTime: new Date(event.endTime) }))
    .filter((event) => event.endTime >= now)
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

  const teamName = (teamId: string | null) => {
    if (!teamId) return "Club-wide";
    return teamsResponse?.teams?.find((team) => team.id === teamId)?.name || "Team event";
  };

  return (
    <Card data-testid="card-club-calendar">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center space-x-2">
          <Calendar className="w-5 h-5 text-primary" />
          <span>Club Calendar</span>
        </CardTitle>
        {isClubManager && (
          <Button size="sm" onClick={() => setShowCreateModal(true)} data-testid="button-add-club-event">
            <Plus className="w-4 h-4 mr-1" />
            Add club event
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading club calendar...</p>
        ) : events.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground">
            <Calendar className="w-8 h-8 mx-auto mb-3 opacity-50" />
            <p className="font-medium mb-1">No upcoming club events</p>
            <p className="text-xs">Club-wide events and visible team events will appear here</p>
          </div>
        ) : (
          <div className="space-y-3">
            {events.map((event) => (
              <div
                key={event.id}
                className="flex items-start space-x-3 p-3 bg-muted/50 rounded-md"
                data-testid={`club-calendar-event-${event.id}`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant="secondary" className="uppercase text-[10px]">{event.type}</Badge>
                    <span className="text-xs text-primary font-medium" data-testid={`club-calendar-scope-${event.id}`}>
                      {isClubWideEvent(event) ? "Club-wide" : teamName(event.teamId)}
                    </span>
                  </div>
                  <p className="font-medium text-sm truncate" data-testid={`club-calendar-name-${event.id}`}>
                    {eventTitle(event)}
                  </p>
                  <p className="text-xs text-muted-foreground" data-testid={`club-calendar-time-${event.id}`}>
                    {format(event.startTime, "EEE d MMM, h:mm a")}
                  </p>
                  {event.location && (
                    <p className="text-xs text-muted-foreground truncate">{event.location}</p>
                  )}
                </div>
                {isClubManager && isClubWideEvent(event) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      if (window.confirm(`Delete "${eventTitle(event)}" from the club calendar?`)) {
                        deleteMutation.mutate(event.id);
                      }
                    }}
                    data-testid={`button-delete-club-event-${event.id}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
      <CreateClubEventModal open={showCreateModal} onOpenChange={setShowCreateModal} />
    </Card>
  );
}
