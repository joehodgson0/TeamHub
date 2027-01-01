import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAuth } from "@/hooks/use-auth";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { clubAssociationSchema, type ClubAssociation, type Player, type Team } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Users, Edit, Plus, Building, Info, CheckCircle, XCircle, UserRoundCog, MailPlus } from "lucide-react";
import CreateTeamModal from "@/components/modals/create-team-modal";
import EditTeamModal from "@/components/modals/edit-team-modal";
import ManageGuardiansDialog from "@/components/modals/manage-guardians-dialog";
import TrialistInviteSection from "@/components/team/trialist-invite-section";
import TrialistRequestsPanel from "@/components/team/trialist-requests-panel";
import TrialistPromotionPanel from "@/components/team/trialist-promotion-panel";

export default function TeamManagementSection() {
  const { user, hasRole, associateWithClub } = useAuth();
  const { toast } = useToast();
  const isCoach = hasRole("coach");
  const isParent = hasRole("parent");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [guardianPlayer, setGuardianPlayer] = useState<Player | null>(null);
  const [guardianRoster, setGuardianRoster] = useState<Player[]>([]);
  
  // Fetch club data from database
  const { data: clubData, isLoading: clubLoading } = useQuery<{ club: any }>({
    queryKey: ["/api/clubs", user?.clubId],
    enabled: !!user?.clubId,
  });
  
  const club = clubData?.club;

  const clubForm = useForm<ClubAssociation>({
    resolver: zodResolver(clubAssociationSchema),
    defaultValues: {
      clubCode: "",
    },
  });

  const onJoinClub = async (data: ClubAssociation) => {
    if (!user) return;

    setIsJoining(true);
    setFeedback(null);

    try {
      const result = await associateWithClub(user.id, data.clubCode);
      
      if (result.success) {
        const clubName = (result as any).clubName || 'the club';
        setFeedback({
          type: "success",
          message: `Successfully joined ${clubName}!`
        });
        clubForm.reset();
        toast({
          title: "Club Association Successful",
          description: `You have joined ${clubName}`,
        });
      } else {
        setFeedback({
          type: "error",
          message: result.error || "Failed to join club"
        });
      }
    } catch (error) {
      setFeedback({
        type: "error",
        message: "An unexpected error occurred"
      });
    } finally {
      setIsJoining(false);
    }
  };

  // For coaches: fetch teams from their club
  const { data: teamsData, isLoading } = useQuery<{ success: boolean; teams: Team[] }>({
    queryKey: ['/api/teams/club', user?.clubId],
    enabled: Boolean(user && isCoach && user.clubId),
  });

  // For Team Management, only show teams the coach manages (not teams where they have dependents)
  const allTeams = teamsData?.teams || [];
  const teams = isCoach && user?.teamIds 
    ? allTeams.filter(team => user.teamIds.includes(team.id))
    : allTeams;
  const canCreateTeam = isCoach && user?.clubId && teams.length === 0;

  // Helper component for individual team with players
  const TeamWithPlayers = ({ team, isCoach, setEditingTeam, setShowEditModal }: { 
    team: Team, 
    isCoach: boolean, 
    setEditingTeam: (team: Team) => void, 
    setShowEditModal: (show: boolean) => void 
  }) => {
    const { data: playersData, isLoading: playersLoading } = useQuery<{ success: boolean; players: Player[] }>({
      queryKey: ['/api/players/team', team.id],
      enabled: Boolean(team?.id),
    });

    const teamPlayers = playersData?.players || [];
    const squadQuery = useQuery<{ success: boolean; board: { allocations: Array<{ playerId: string | null; number: number; status: string }>; children: Array<{ playerId: string; allocation: { number: number; status: string } | null }> } }>({
      queryKey: ["/api/teams", team.id, "squad-numbers"],
      enabled: Boolean(team?.id),
    });
    const squadByPlayer = new Map<string, number>();
    for (const row of squadQuery.data?.board.allocations ?? []) {
      if (row.playerId && row.status === "approved") squadByPlayer.set(row.playerId, row.number);
    }
    for (const child of squadQuery.data?.board.children ?? []) {
      if (child.allocation?.status === "approved") squadByPlayer.set(child.playerId, child.allocation.number);
    }
    const playerCount = teamPlayers.length;
    const totalGames = (team.wins || 0) + (team.draws || 0) + (team.losses || 0);
    const { toast: toastLocal } = useToast();
    const [parentInviteEmail, setParentInviteEmail] = useState("");
    const [coachInviteEmail, setCoachInviteEmail] = useState("");

    const inviteMutation = useMutation({
      mutationFn: async ({ email, role }: { email: string; role: "parent" | "coach" }) => {
        const response = await apiRequest("POST", `/api/teams/${team.id}/invitations`, { email, role });
        return response.json();
      },
      onSuccess: (_result, variables) => {
        if (variables.role === "parent") setParentInviteEmail("");
        else setCoachInviteEmail("");
        toastLocal({
          title: "Invitation sent",
          description: `${variables.email} can now join ${team.name} from the emailed link.`,
        });
      },
      onError: (error: Error) => toastLocal({
        variant: "destructive",
        title: "Unable to send invitation",
        description: error.message,
      }),
    });

    const midWeekMutation = useMutation({
      mutationFn: async (midWeekTraining: boolean) => {
        const res = await apiRequest("PATCH", `/api/teams/${team.id}/mid-week-training`, { midWeekTraining });
        return res.json();
      },
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['/api/teams/club', team.clubId] });
      },
      onError: () => {
        toastLocal({
          variant: "destructive",
          title: "Error",
          description: "Failed to update mid-week training setting.",
        });
      },
    });

    return (
      <div
        className="p-4 bg-muted/50 rounded-lg space-y-3"
        data-testid={`team-card-${team.id}`}
      >
        {/* Team Header */}
        <div className="flex items-center justify-between">
          <div className="flex-1">
            <div className="flex items-center space-x-2 mb-1">
              <h4 className="font-medium" data-testid={`team-name-${team.id}`}>
                {team.name || 'Unknown Team'}
              </h4>
              <Badge variant="outline" className="text-xs">
                {team.ageGroup || 'Unknown'}
              </Badge>
            </div>
            <div className="flex items-center space-x-4 text-sm text-muted-foreground">
              <span data-testid={`team-players-${team.id}`}>
                {playerCount} players
              </span>
              {totalGames > 0 && (
                <>
                  <span>•</span>
                  <span data-testid={`team-record-${team.id}`}>
                    {team.wins || 0}W {team.draws || 0}D {team.losses || 0}L
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1" data-testid={`team-code-${team.id}`}>
              Code: {team.code || 'Unknown'}
            </p>
            <div className="flex items-center space-x-2 mt-2">
              {isCoach ? (
                <>
                  <Switch
                    id={`mid-week-${team.id}`}
                    checked={!!team.midWeekTraining}
                    onCheckedChange={(checked) => midWeekMutation.mutate(checked)}
                    disabled={midWeekMutation.isPending}
                    data-testid={`switch-mid-week-${team.id}`}
                  />
                  <Label htmlFor={`mid-week-${team.id}`} className="text-xs text-muted-foreground">
                    Mid-week training (affects season fees)
                  </Label>
                </>
              ) : (
                team.midWeekTraining && (
                  <Badge variant="secondary" className="text-xs">Mid-week training</Badge>
                )
              )}
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {isCoach && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingTeam(team);
                  setShowEditModal(true);
                }}
                data-testid={`button-edit-team-${team.id}`}
              >
                <Edit className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>

        {isCoach && (
          <div className="rounded-md border bg-background/70 p-3 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <MailPlus className="h-4 w-4" />
              Invite by email
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <Input
                type="email"
                value={parentInviteEmail}
                onChange={(event) => setParentInviteEmail(event.target.value)}
                placeholder="Parent email"
                data-testid={`input-parent-invite-${team.id}`}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!parentInviteEmail.trim() || inviteMutation.isPending}
                onClick={() => inviteMutation.mutate({ email: parentInviteEmail.trim(), role: "parent" })}
              >
                Invite parent
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <Input
                type="email"
                value={coachInviteEmail}
                onChange={(event) => setCoachInviteEmail(event.target.value)}
                placeholder="Second coach email"
                data-testid={`input-coach-invite-${team.id}`}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!coachInviteEmail.trim() || inviteMutation.isPending}
                onClick={() => inviteMutation.mutate({ email: coachInviteEmail.trim(), role: "coach" })}
              >
                Invite coach
              </Button>
            </div>
          </div>
        )}
        {isCoach && <TrialistRequestsPanel teamId={team.id} />}
        {isCoach && <TrialistPromotionPanel teamId={team.id} />}

        {/* Players List */}
        {playersLoading ? (
          <div className="text-center py-2 text-muted-foreground">
            <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-1"></div>
            <p className="text-xs">Loading players...</p>
          </div>
        ) : teamPlayers.length === 0 ? (
          <div className="text-center py-2 text-muted-foreground">
            <p className="text-xs">No players in this team yet</p>
          </div>
        ) : (
          <div className="space-y-1" data-testid={`players-list-${team.id}`}>
            <p className="text-xs font-medium text-muted-foreground mb-2">Players:</p>
            <div className="grid grid-cols-1 gap-1">
              {teamPlayers.map((player: Player) => (
                <div
                  key={player.id}
                  className="flex items-center justify-between text-xs p-2 bg-background/50 rounded"
                  data-testid={`player-item-${team.id}-${player.id}`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    {player.name}
                    {squadByPlayer.has(player.id) && (
                      <Badge variant="outline" data-testid={`player-squad-number-${player.id}`}>#{squadByPlayer.get(player.id)}</Badge>
                    )}
                    {player.isTrialist && <Badge variant="secondary">Trialist</Badge>}
                  </span>
                  <div className="flex items-center space-x-2 text-muted-foreground">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setGuardianRoster(teamPlayers);
                        setGuardianPlayer(player);
                      }}
                      title="Manage parents or merge duplicate"
                    >
                      <UserRoundCog className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };


  // If user has no club AND (has no roles OR is a coach), show join club form
  if (!user?.clubId && (!isCoach && !isParent || isCoach)) {
    return (
      <Card data-testid="card-join-club">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Building className="w-5 h-5 text-primary" />
            <span>Join Club to Manage Teams</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            You need to join a club before you can create or manage teams.
          </p>
          
          <Form {...clubForm}>
            <form onSubmit={clubForm.handleSubmit(onJoinClub)} className="space-y-4" data-testid="form-join-club">
              <FormField
                control={clubForm.control}
                name="clubCode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Club Code</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter 8-character club code"
                        data-testid="input-club-code"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button
                type="submit"
                className="w-full"
                disabled={isJoining}
                data-testid="button-join-club"
              >
                {isJoining ? "Joining..." : "Join Club"}
              </Button>
            </form>
          </Form>

          {feedback && (
            <Alert className={feedback.type === "success" ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"} data-testid="club-feedback">
              <div className="flex items-center space-x-2">
                {feedback.type === "success" ? (
                  <CheckCircle className="w-4 h-4 text-green-600" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600" />
                )}
                <AlertDescription className={feedback.type === "success" ? "text-green-800" : "text-red-800"}>
                  {feedback.message}
                </AlertDescription>
              </div>
            </Alert>
          )}

          <Alert data-testid="demo-info">
            <Info className="w-4 h-4" />
            <AlertDescription>
              <div className="space-y-2">
                <p className="font-medium">Demo Information</p>
                <ul className="text-sm space-y-1">
                  <li>• Club: <strong>Hilly Fielders FC</strong></li>
                  <li>• Valid codes start with "1" (e.g., "1ABC2345")</li>
                  <li>• Invalid codes show error message</li>
                </ul>
              </div>
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    );
  }


  // Show nothing if user has no roles
  if (!isCoach && !isParent) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* Current Club Info - only show if user has a club */}
      {club && user?.clubId && (
        <Card data-testid="card-current-club">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Building className="w-5 h-5 text-primary" />
              <span>Current Club</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center space-x-4 p-3 bg-primary/10 rounded-lg">
              <div className="w-10 h-10 bg-primary rounded-lg flex items-center justify-center">
                <Building className="w-5 h-5 text-primary-foreground" />
              </div>
              <div>
                <h4 className="font-semibold" data-testid="text-club-name">{club.name}</h4>
                <p className="text-sm text-muted-foreground" data-testid="text-club-established">
                  Established {club.established}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {isParent && <TrialistInviteSection />}

      {/* Teams Management - Only for Coaches */}
      {isCoach && (
        <Card data-testid="card-current-teams">
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Users className="w-5 h-5 text-primary" />
              <span>{isCoach ? "Your Teams" : "Associated Teams"}</span>
            </div>
            {canCreateTeam && (
              <Button
                onClick={() => setShowCreateModal(true)}
                size="sm"
                data-testid="button-create-team"
              >
                <Plus className="w-4 h-4 mr-2" />
                Create Team
              </Button>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {isLoading ? (
              <div className="text-center py-6 text-muted-foreground">
                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
                <p className="text-sm">Loading teams...</p>
              </div>
            ) : teams.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground">
                <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">
                  {isCoach ? "No teams created yet" : "No teams associated"}
                </p>
                <p className="text-xs mt-1">
                  {isCoach 
                    ? "Create your first team to get started" 
                    : "Join a team using a team code"
                  }
                </p>
              </div>
            ) : (
              teams.map((team: Team) => {
                if (!team) return null;
                return (
                  <TeamWithPlayers
                    key={team.id}
                    team={team}
                    isCoach={isCoach}
                    setEditingTeam={setEditingTeam}
                    setShowEditModal={setShowEditModal}
                  />
                );
              })
            )}
          </div>
        </CardContent>
        
        <CreateTeamModal 
          open={showCreateModal} 
          onOpenChange={setShowCreateModal} 
        />
        <EditTeamModal 
          open={showEditModal} 
          onOpenChange={setShowEditModal}
          team={editingTeam}
        />
      </Card>
      )}



      {/* Modals */}
      <CreateTeamModal 
        open={showCreateModal} 
        onOpenChange={setShowCreateModal} 
      />
      <EditTeamModal 
        open={showEditModal} 
        onOpenChange={setShowEditModal}
        team={editingTeam}
      />
      <ManageGuardiansDialog
        player={guardianPlayer}
        onOpenChange={(open) => { if (!open) setGuardianPlayer(null); }}
        duplicateCandidates={guardianPlayer ? guardianRoster.filter((candidate) =>
          candidate.id !== guardianPlayer.id &&
          candidate.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-GB") === guardianPlayer.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-GB") &&
          new Date(candidate.dateOfBirth).toISOString().slice(0, 10) === new Date(guardianPlayer.dateOfBirth).toISOString().slice(0, 10)
        ) : []}
      />
    </div>
  );
}
