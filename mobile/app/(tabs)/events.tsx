import { useState, useMemo, memo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl } from 'react-native';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useUser } from '@/context/UserContext';
import { API_BASE_URL } from '@/lib/config';
import { invalidateEventData, refreshAllVisibleData } from '@/lib/queryKeys';
import { AddEventModal } from '@/components/modals/AddEventModal';
import { MatchResultModal } from '@/components/modals/MatchResultModal';
import { MatchOutcomeModal } from '@/components/modals/MatchOutcomeModal';
import { MaterialIcons } from '@expo/vector-icons';
import { getEventParticipationPhase } from '@shared/event-participation';
import { getUnplayedMatchOutcomeLabel, isUnplayedMatchOutcome } from '@shared/event-outcome';
import { LocationMapLinks } from '@/components/LocationMapLinks';
import { AddClubEventModal } from '@/components/modals/AddClubEventModal';
import { isClubWideEvent } from '@shared/club-event';

type EventRosterPlayer = { id: string; name: string };

const EventAvailabilityBreakdown = memo(function EventAvailabilityBreakdown({
  event,
  canManage,
}: {
  event: any;
  canManage: boolean;
}) {
  const [isExpanded, setIsExpanded] = useState(!canManage);
  const { data: playersResponse, isLoading, isError } = useQuery<{ success: boolean; players: EventRosterPlayer[] }>({
    queryKey: ['/api/events', event.id, 'roster'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/events/${event.id}/roster`, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Failed to load the event player list');
      return response.json();
    },
    enabled: !!event.id,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ playerId, status, kind }: { playerId: string; status: string; kind: 'availability' | 'attendance' }) => {
      const response = await fetch(`${API_BASE_URL}/api/events/${event.id}/${kind}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'com.myapp.mobile',
        },
        credentials: 'include',
        body: JSON.stringify({ playerId, [kind]: status }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Update failed');
    },
    onSuccess: () => invalidateEventData(),
    onError: (error: Error) => Alert.alert('Update failed', error.message),
  });

  if (isLoading) {
    return <Text style={styles.availabilityLoading}>Loading player availability...</Text>;
  }
  if (isError) {
    return <Text style={styles.availabilityError}>The event player list could not be loaded.</Text>;
  }

  const players = playersResponse?.players || [];
  if (players.length === 0) return null;
  const phase = getEventParticipationPhase(event.startTime, event.endTime);

  const available = players.filter((player) => event.availability?.[player.id] === 'available');
  const unavailable = players.filter((player) => event.availability?.[player.id] === 'unavailable');
  const pending = players.filter((player) =>
    !event.availability?.[player.id] || event.availability[player.id] === 'pending'
  );
  const attended = players.filter((player) => event.attendance?.[player.id] === 'attended');
  const absent = players.filter((player) => event.attendance?.[player.id] === 'absent');
  const attendancePending = players.filter((player) => !event.attendance?.[player.id]);
  const names = (group: EventRosterPlayer[]) => group.length > 0
    ? group.map((player) => player.name).join(', ')
    : 'None';

  return (
    <View style={styles.availabilityBreakdown}>
      <TouchableOpacity
        style={styles.availabilityHeader}
        accessibilityRole="button"
        accessibilityLabel={`Player availability: ${available.length} available, ${unavailable.length} not available, ${pending.length} awaiting response`}
        accessibilityHint={isExpanded ? 'Hide player lists and coach controls' : 'Show player lists and coach controls'}
        accessibilityState={{ expanded: isExpanded }}
        testID={`event-availability-toggle-${event.id}`}
        onPress={() => setIsExpanded((expanded) => !expanded)}
      >
        <View style={styles.availabilityHeaderText}>
          <Text style={styles.availabilityBreakdownTitle}>Player availability</Text>
          <Text style={styles.availabilitySummary}>
            {available.length} available · {unavailable.length} not available · {pending.length} awaiting
          </Text>
        </View>
        <MaterialIcons
          name={isExpanded ? 'expand-less' : 'expand-more'}
          size={24}
          color="#6B7280"
        />
      </TouchableOpacity>
      {isExpanded && (
        <View style={styles.availabilityDetails}>
          <View style={[styles.availabilityGroup, styles.availableGroup]}>
            <Text style={[styles.availabilityGroupLabel, styles.availableLabel]}>
              Available ({available.length})
            </Text>
            <Text style={[styles.availabilityNames, styles.availableNames]}>{names(available)}</Text>
          </View>
          <View style={[styles.availabilityGroup, styles.unavailableGroup]}>
            <Text style={[styles.availabilityGroupLabel, styles.unavailableLabel]}>
              Not available ({unavailable.length})
            </Text>
            <Text style={[styles.availabilityNames, styles.unavailableNames]}>{names(unavailable)}</Text>
          </View>
          <View style={[styles.availabilityGroup, styles.pendingGroup]}>
            <Text style={[styles.availabilityGroupLabel, styles.pendingLabel]}>
              Awaiting response ({pending.length})
            </Text>
            <Text style={[styles.availabilityNames, styles.pendingNames]}>{names(pending)}</Text>
          </View>
          {phase === 'completed' && (
            <>
              <Text style={styles.availabilityBreakdownTitle}>Recorded attendance</Text>
              <View style={[styles.availabilityGroup, styles.availableGroup]}>
                <Text style={[styles.availabilityGroupLabel, styles.availableLabel]}>Attended ({attended.length})</Text>
                <Text style={[styles.availabilityNames, styles.availableNames]}>{names(attended)}</Text>
              </View>
              <View style={[styles.availabilityGroup, styles.unavailableGroup]}>
                <Text style={[styles.availabilityGroupLabel, styles.unavailableLabel]}>Absent ({absent.length})</Text>
                <Text style={[styles.availabilityNames, styles.unavailableNames]}>{names(absent)}</Text>
              </View>
              <View style={[styles.availabilityGroup, styles.pendingGroup]}>
                <Text style={[styles.availabilityGroupLabel, styles.pendingLabel]}>Not recorded ({attendancePending.length})</Text>
                <Text style={[styles.availabilityNames, styles.pendingNames]}>{names(attendancePending)}</Text>
              </View>
            </>
          )}
          {canManage && (
            <View style={styles.coachStatusSection}>
              <Text style={styles.coachStatusTitle}>
                {phase === 'upcoming'
                  ? 'Set player availability'
                  : phase === 'completed'
                    ? 'Record actual attendance'
                    : 'Event in progress - attendance can be recorded after it ends'}
              </Text>
              {phase !== 'in_progress' && players.map((player) => {
                const isCompleted = phase === 'completed';
                const status = isCompleted
                  ? event.attendance?.[player.id]
                  : event.availability?.[player.id] || 'pending';
                const positiveStatus = isCompleted ? 'attended' : 'available';
                const negativeStatus = isCompleted ? 'absent' : 'unavailable';
                return (
                  <View key={player.id} style={styles.coachPlayerRow}>
                    <Text style={styles.coachPlayerName}>{player.name}</Text>
                    <View style={styles.availabilityButtons}>
                      <TouchableOpacity
                        style={[styles.coachStatusButton, status === positiveStatus && styles.availableBtnActive]}
                        disabled={updateStatusMutation.isPending}
                        onPress={() => updateStatusMutation.mutate({
                          playerId: player.id,
                          status: positiveStatus,
                          kind: isCompleted ? 'attendance' : 'availability',
                        })}
                      >
                        <Text style={[styles.coachStatusButtonText, status === positiveStatus && styles.availableBtnTextActive]}>
                          {isCompleted ? 'Attended' : 'Available'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.coachStatusButton, status === negativeStatus && styles.unavailableBtnActive]}
                        disabled={updateStatusMutation.isPending}
                        onPress={() => updateStatusMutation.mutate({
                          playerId: player.id,
                          status: negativeStatus,
                          kind: isCompleted ? 'attendance' : 'availability',
                        })}
                      >
                        <Text style={[styles.coachStatusButtonText, status === negativeStatus && styles.unavailableBtnTextActive]}>
                          {isCompleted ? 'Absent' : 'Not available'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}
    </View>
  );
});

function Events() {
  const { user, hasRole, isClubManager } = useUser();
  const [eventView, setEventView] = useState<'upcoming' | 'past'>('upcoming');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showClubEventModal, setShowClubEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<any>(null);
  const [selectedFixture, setSelectedFixture] = useState<any>(null);
  const [matchOutcomeFixture, setMatchOutcomeFixture] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshAllVisibleData();
    setRefreshing(false);
  };

  const { data: eventsResponse, isLoading } = useQuery({
    queryKey: ['/api/events/all-session'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/events/all-session`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: !!user,
  });

  // Fetch teams for displaying team names - load instantly from cache
  const { data: teamsResponse } = useQuery({
    queryKey: ['/api/teams/club', user?.clubId],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/teams/club/${user?.clubId}`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: !!user?.clubId,
  });

  // Fetch user's players/dependents for availability filtering - load instantly from cache
  // Works for both parents and coaches who have dependents
  const { data: playersResponse } = useQuery({
    queryKey: ['/api/players/parent', user?.id],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/players/parent/${user?.id}`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: !!user?.id,
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (eventId: string) => {
      const response = await fetch(`${API_BASE_URL}/api/events/${eventId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result;
    },
    onSuccess: () => {
      invalidateEventData();
      Alert.alert('Success', 'Event deleted successfully');
    },
    onError: () => {
      Alert.alert('Error', 'Failed to delete event');
    },
  });

  const updateAvailabilityMutation = useMutation({
    mutationFn: async ({ eventId, playerId, availability }: { eventId: string; playerId: string; availability: string }) => {
      const response = await fetch(`${API_BASE_URL}/api/events/${eventId}/availability`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'com.myapp.mobile',
        },
        credentials: 'include',
        body: JSON.stringify({ playerId, availability }),
      });
      if (!response.ok) throw new Error('Failed to update availability');
      return response.json();
    },
    onSuccess: () => {
      invalidateEventData();
    },
    onError: (error: any) => {
      Alert.alert('Error', error?.message || 'Failed to update availability');
    },
  });

  const updateMatchOutcomeMutation = useMutation({
    mutationFn: async ({
      eventId,
      status,
      forfeitedSide,
    }: {
      eventId: string;
      status: 'scheduled' | 'cancelled' | 'forfeit';
      forfeitedSide?: 'team' | 'opponent';
    }) => {
      const response = await fetch(`${API_BASE_URL}/api/events/${eventId}/outcome`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'com.myapp.mobile',
        },
        credentials: 'include',
        body: JSON.stringify({ status, ...(status === 'forfeit' ? { forfeitedSide } : {}) }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Failed to update match outcome');
      return result;
    },
    onSuccess: () => {
      invalidateEventData();
      setMatchOutcomeFixture(null);
      Alert.alert('Success', 'Match outcome updated. No score or team statistics were changed.');
    },
    onError: (error: Error) => Alert.alert('Could not update match', error.message),
  });

  // Memoize filtered events - prevent recalculation on every render
  const events = useMemo(() => {
    const allEvents = eventsResponse?.events || [];
    const now = new Date();
    return allEvents
      .filter((event: any) => eventView === 'upcoming'
        ? new Date(event.endTime) >= now
        : new Date(event.endTime) < now)
      .sort((a: any, b: any) => eventView === 'upcoming'
        ? new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
        : new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  }, [eventsResponse?.events, eventView]);

  // Memoize teams array
  const teams = useMemo(() => teamsResponse?.teams || [], [teamsResponse?.teams]);

  const getTeamName = (teamId: string) => {
    const team = teams.find((t: any) => t.id === teamId);
    if (!team) return 'Unknown Team';
    return team.ageGroup ? `${team.ageGroup} ${team.name}` : team.name;
  };

  const formatEventTime = (startTime: string, endTime: string) => {
    const start = new Date(startTime);
    const end = new Date(endTime);
    const startTimeStr = start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    const endTimeStr = end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    return `${startTimeStr} - ${endTimeStr}`;
  };

  const formatEventDate = (date: string) => {
    return new Date(date).toLocaleDateString('en-US', { 
      weekday: 'short', 
      month: 'short', 
      day: 'numeric', 
      year: 'numeric' 
    });
  };

  const getEventTypeBadgeColor = (type: string) => {
    switch (type) {
      case 'match':
        return '#DC2626';
      case 'training':
        return '#059669';
      case 'tournament':
        return '#7C3AED';
      default:
        return '#6B7280';
    }
  };

  const canCreateEvent = hasRole('coach');
  const clubId = user?.activeClubId || user?.clubId;

  const { data: clubCalendarResponse } = useQuery({
    queryKey: ['/api/clubs', clubId, 'calendar'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/clubs/${clubId}/calendar`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: !!clubId,
  });
  
  const canManageEvent = (event: any) => {
    if (isClubWideEvent(event)) return isClubManager;
    return hasRole('coach') && user?.teamIds?.includes(event.teamId);
  };

  const getUserPlayersForEvent = (event: any) => {
    // For both parents and coaches, check if they have dependents on this team
    const players = playersResponse?.players || [];
    if (players.length === 0) return [];
    
    // Only show availability for fixtures (not social events)
    if (event.type === 'social') return [];

    // Get players on this event's team
    const team = teams.find((t: any) => t.id === event.teamId);
    if (!team) return [];

    return players.filter((player: any) => team.playerIds?.includes(player.id));
  };

  const handleAvailabilityUpdate = (eventId: string, playerId: string, availability: string) => {
    updateAvailabilityMutation.mutate({ eventId, playerId, availability });
  };

  const getPlayerAvailability = (event: any, playerId: string) => {
    return event?.availability?.[playerId] || 'pending';
  };
  
  const isEventCompleted = (event: any) => {
    const eventEndTime = new Date(event.endTime);
    const now = new Date();
    return now > eventEndTime;
  };

  const canUpdateResult = (event: any) => {
    return hasRole('coach') && 
           event.type === 'match' && 
           !isUnplayedMatchOutcome(event.result) &&
           user?.teamIds?.includes(event.teamId) &&
           isEventCompleted(event);
  };

  const handleDeleteEvent = (eventId: string, eventName: string) => {
    Alert.alert(
      'Delete Event',
      `Are you sure you want to delete "${eventName}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => deleteEventMutation.mutate(eventId),
        },
      ]
    );
  };

  return (
    <ScrollView 
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>Events & Fixtures</Text>
          {canCreateEvent && (
            <TouchableOpacity
              style={styles.addButton}
              onPress={() => setShowAddModal(true)}
            >
              <Text style={styles.addButtonText}>+ Add Event</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.clubCalendarCard}>
          <View style={styles.clubCalendarHeader}>
            <Text style={styles.clubCalendarTitle}>Club Calendar</Text>
            {isClubManager && (
              <TouchableOpacity onPress={() => setShowClubEventModal(true)}>
                <Text style={styles.addButtonText}>+ Club event</Text>
              </TouchableOpacity>
            )}
          </View>
          {(clubCalendarResponse?.events || [])
            .filter((event: any) => new Date(event.endTime) >= new Date())
            .slice(0, 6)
            .map((event: any) => (
              <View key={event.id} style={styles.clubCalendarItem}>
                <Text style={styles.clubCalendarItemTitle}>
                  {event.name || (event.type === 'match' && event.opponent ? `vs ${event.opponent}` : event.type)}
                </Text>
                <Text style={styles.clubCalendarItemMeta}>
                  {isClubWideEvent(event) ? 'Club-wide' : getTeamName(event.teamId)} · {formatEventDate(event.startTime)}
                </Text>
              </View>
            ))}
          {(clubCalendarResponse?.events || []).filter((event: any) => new Date(event.endTime) >= new Date()).length === 0 && (
            <Text style={styles.emptyText}>No upcoming club events</Text>
          )}
        </View>
        <View style={styles.eventToggle}>
          <TouchableOpacity
            style={[styles.eventToggleButton, eventView === 'upcoming' && styles.eventToggleButtonActive]}
            onPress={() => setEventView('upcoming')}
          >
            <Text style={[styles.eventToggleText, eventView === 'upcoming' && styles.eventToggleTextActive]}>
              Upcoming
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.eventToggleButton, eventView === 'past' && styles.eventToggleButtonActive]}
            onPress={() => setEventView('past')}
          >
            <Text style={[styles.eventToggleText, eventView === 'past' && styles.eventToggleTextActive]}>
              Past
            </Text>
          </TouchableOpacity>
        </View>
        {isLoading ? (
          <Text style={styles.loadingText}>Loading events...</Text>
        ) : events.length > 0 ? (
          <View style={styles.eventsContainer}>
            {events.map((event: any) => {
              const isMatch = event.type === 'match';
              const teamName = event.teamId ? getTeamName(event.teamId) : '';
              const opponent = event.opponent || 'TBD';
              
              // Get title based on event type
              let eventTitle = event.name || event.title;
              if (!eventTitle) {
                if (event.type === 'training') {
                  eventTitle = 'Training Session';
                } else if (event.type === 'tournament') {
                  eventTitle = 'Tournament';
                } else if (event.type === 'social') {
                  eventTitle = 'Social Event';
                } else {
                  eventTitle = 'Event';
                }
              }
              
              const unplayedOutcome = isUnplayedMatchOutcome(event.result) ? event.result : null;
              return (
              <View key={event.id} style={styles.eventCard}>
                <View style={styles.eventHeader}>
                  <View style={styles.eventTitleContainer}>
                    {isMatch ? (
                      <>
                        <Text style={styles.eventTitle}>{isClubWideEvent(event) ? (event.name || `Club vs ${opponent}`) : `${teamName} vs ${opponent}`}</Text>
                        {event.friendly && (
                          <Text style={styles.friendlyLabel}>⚽ Friendly Match</Text>
                        )}
                      </>
                    ) : (
                      <>
                        <Text style={styles.eventTitle}>{eventTitle}</Text>
                        {(event.teamId || isClubWideEvent(event)) && (
                          <Text style={styles.teamName}>{isClubWideEvent(event) ? 'Club-wide' : teamName}</Text>
                        )}
                      </>
                    )}
                  </View>
                  <View style={[styles.typeBadge, { backgroundColor: getEventTypeBadgeColor(event.type) }]}>
                    <Text style={styles.typeBadgeText}>{event.type}</Text>
                  </View>
                </View>

                {unplayedOutcome && (
                  <View style={styles.outcomeBadge} testID={`event-outcome-${event.id}`}>
                    <Text style={styles.outcomeBadgeText}>
                      {getUnplayedMatchOutcomeLabel(unplayedOutcome, teamName, opponent || 'Opponent')}
                    </Text>
                  </View>
                )}
                
                <Text style={styles.eventDate}>{formatEventDate(event.startTime)}</Text>
                <Text style={styles.eventTime}>{formatEventTime(event.startTime, event.endTime)}</Text>
                
                {event.location && (
                  <>
                    <Text style={styles.eventLocation}>📍 {event.location}</Text>
                    {isMatch && !unplayedOutcome && <LocationMapLinks location={event.location} />}
                  </>
                )}
                
                {event.additionalInfo && (
                  <View style={styles.additionalInfoContainer}>
                    <Text style={styles.additionalInfoLabel}>ℹ️ Additional Info:</Text>
                    <Text style={styles.additionalInfoText}>{event.additionalInfo}</Text>
                  </View>
                )}
                
                {canManageEvent(event) && (
                  <View style={styles.actionButtons}>
                    {isMatch && (
                      <TouchableOpacity
                        style={styles.matchOutcomeButton}
                        accessibilityRole="button"
                        accessibilityLabel="Manage match outcome"
                        onPress={() => setMatchOutcomeFixture(event)}
                      >
                        <Text style={styles.matchOutcomeButtonText}>Outcome</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={styles.iconButton}
                      onPress={() => setEditingEvent(event)}
                    >
                      <MaterialIcons name="edit" size={20} color="#007AFF" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.iconButton}
                      onPress={() => handleDeleteEvent(event.id, event.name || event.title || 'event')}
                    >
                      <MaterialIcons name="delete" size={20} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                )}
                
                {canUpdateResult(event) && (
                  <TouchableOpacity
                    style={styles.updateResultButton}
                    onPress={() => setSelectedFixture(event)}
                  >
                    <Text style={styles.updateResultButtonText}>Update Result</Text>
                  </TouchableOpacity>
                )}

                {!unplayedOutcome && <EventAvailabilityBreakdown event={event} canManage={!!canManageEvent(event)} />}

                {!unplayedOutcome && !canManageEvent(event) && getUserPlayersForEvent(event).length > 0 && new Date() < new Date(event.startTime) && (
                  <View style={styles.availabilitySection}>
                    <Text style={styles.availabilitySectionTitle}>Mark Player Availability:</Text>
                    {getUserPlayersForEvent(event).map((player: any) => {
                      const availability = getPlayerAvailability(event, player.id);
                      return (
                        <View key={player.id} style={styles.playerAvailabilityCard}>
                          <View style={styles.playerInfo}>
                            <Text style={styles.playerName}>
                              {player.name}
                            </Text>
                            <Text style={styles.playerStatus}>
                              {availability === 'available' ? '✓ Available' : 
                               availability === 'unavailable' ? '✗ Unavailable' : 
                               '⏱ Pending'}
                            </Text>
                          </View>
                          <View style={styles.availabilityButtons}>
                            <TouchableOpacity
                              style={[
                                styles.availabilityBtn,
                                availability === 'available' && styles.availableBtnActive,
                              ]}
                              onPress={() => handleAvailabilityUpdate(event.id, player.id, 'available')}
                              disabled={updateAvailabilityMutation.isPending}
                            >
                              <Text
                                style={[
                                  styles.availabilityBtnText,
                                  availability === 'available' && styles.availableBtnTextActive,
                                ]}
                              >
                                ✓
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[
                                styles.availabilityBtn,
                                availability === 'unavailable' && styles.unavailableBtnActive,
                              ]}
                              onPress={() => handleAvailabilityUpdate(event.id, player.id, 'unavailable')}
                              disabled={updateAvailabilityMutation.isPending}
                            >
                              <Text
                                style={[
                                  styles.availabilityBtnText,
                                  availability === 'unavailable' && styles.unavailableBtnTextActive,
                                ]}
                              >
                                ✗
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
            })}
          </View>
        ) : (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
              {eventView === 'upcoming' ? 'No upcoming events' : 'No past events'}
            </Text>
            <Text style={styles.emptySubtext}>
              {eventView === 'upcoming'
                ? 'Events and fixtures will appear here when scheduled'
                : 'Completed events will appear here'}
            </Text>
          </View>
        )}
      </View>

      <AddEventModal
        visible={showAddModal || !!editingEvent}
        onClose={() => {
          setShowAddModal(false);
          setEditingEvent(null);
        }}
        eventToEdit={editingEvent}
      />
      <AddClubEventModal
        visible={showClubEventModal}
        clubId={clubId}
        onClose={() => setShowClubEventModal(false)}
      />
      
      <MatchResultModal
        visible={!!selectedFixture}
        fixture={selectedFixture}
        onClose={() => setSelectedFixture(null)}
      />
      <MatchOutcomeModal
        visible={!!matchOutcomeFixture}
        fixture={matchOutcomeFixture}
        saving={updateMatchOutcomeMutation.isPending}
        onClose={() => setMatchOutcomeFixture(null)}
        onSave={(status, forfeitedSide) => {
          if (!matchOutcomeFixture) return;
          updateMatchOutcomeMutation.mutate({
            eventId: matchOutcomeFixture.id,
            status,
            forfeitedSide,
          });
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  addButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  addButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  eventToggle: {
    flexDirection: 'row',
    padding: 4,
    marginBottom: 20,
    borderRadius: 9,
    backgroundColor: '#F3F4F6',
  },
  eventToggleButton: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 7,
    alignItems: 'center',
  },
  eventToggleButtonActive: {
    backgroundColor: '#007AFF',
  },
  eventToggleText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  eventToggleTextActive: {
    color: '#FFFFFF',
  },
  loadingText: {
    textAlign: 'center',
    color: '#666',
    marginTop: 20,
  },
  eventsContainer: {
    gap: 15,
  },
  eventCard: {
    padding: 16,
    backgroundColor: '#f9f9f9',
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#007AFF',
  },
  eventHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  eventTitleContainer: {
    flex: 1,
    marginRight: 8,
  },
  eventTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
    color: '#111827',
  },
  teamName: {
    fontSize: 14,
    color: '#007AFF',
    fontWeight: '500',
  },
  friendlyLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#3B82F6',
    marginTop: 4,
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  outcomeBadge: {
    alignSelf: 'flex-start',
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#FEF3C7',
  },
  outcomeBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  typeBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  eventDate: {
    fontSize: 15,
    color: '#333',
    marginBottom: 4,
    fontWeight: '500',
  },
  eventTime: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  eventLocation: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  eventOpponent: {
    fontSize: 14,
    color: '#007AFF',
    fontWeight: '500',
    marginTop: 4,
  },
  additionalInfoContainer: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  additionalInfoLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 4,
  },
  additionalInfoText: {
    fontSize: 14,
    color: '#374151',
    lineHeight: 20,
  },
  actionButtons: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 12,
  },
  matchOutcomeButton: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 6,
  },
  matchOutcomeButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  iconButton: {
    padding: 8,
    backgroundColor: '#f9f9f9',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  updateResultButton: {
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#10B981',
    borderRadius: 6,
    alignItems: 'center',
  },
  updateResultButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  availabilityLoading: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    color: '#6B7280',
    fontSize: 12,
  },
  availabilityError: {
    marginTop: 12,
    color: '#B91C1C',
    fontSize: 12,
  },
  availabilityBreakdown: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    gap: 8,
  },
  availabilityBreakdownTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  availabilityHeader: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  availabilityHeaderText: {
    flex: 1,
    gap: 2,
  },
  availabilitySummary: {
    color: '#6B7280',
    fontSize: 12,
    lineHeight: 16,
  },
  availabilityDetails: {
    gap: 8,
  },
  availabilityGroup: {
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  availableGroup: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  unavailableGroup: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  pendingGroup: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  availabilityGroupLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 3,
  },
  availabilityNames: {
    fontSize: 13,
    lineHeight: 18,
  },
  availableLabel: {
    color: '#065F46',
  },
  availableNames: {
    color: '#047857',
  },
  unavailableLabel: {
    color: '#991B1B',
  },
  unavailableNames: {
    color: '#B91C1C',
  },
  pendingLabel: {
    color: '#92400E',
  },
  pendingNames: {
    color: '#B45309',
  },
  availabilitySection: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  coachStatusSection: {
    marginTop: 4,
    gap: 8,
  },
  coachStatusTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    marginTop: 4,
  },
  coachPlayerRow: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 8,
  },
  coachPlayerName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  coachStatusButton: {
    flex: 1,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coachStatusButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  availabilitySectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  playerAvailabilityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    padding: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  playerInfo: {
    flex: 1,
    marginRight: 12,
  },
  playerName: {
    fontSize: 15,
    color: '#111827',
    fontWeight: '600',
    marginBottom: 3,
  },
  playerStatus: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500',
  },
  availabilityButtons: {
    flexDirection: 'row',
    gap: 6,
  },
  availabilityBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  availabilityBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#9CA3AF',
  },
  availableBtnActive: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  availableBtnTextActive: {
    color: '#FFFFFF',
  },
  unavailableBtnActive: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  unavailableBtnTextActive: {
    color: '#FFFFFF',
  },
  clubCalendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  clubCalendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  clubCalendarTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  clubCalendarItem: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  clubCalendarItemTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  clubCalendarItemMeta: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 2,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
  },
});

// Memoize to prevent unnecessary re-renders on tab switch
export default memo(Events);
