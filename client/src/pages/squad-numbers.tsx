import { useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { getCurrentSeason } from "@/lib/season";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type TeamOption = { id: string; name: string; clubId: string; ageGroup: string };
type Allocation = {
  id: string;
  playerId: string | null;
  playerName?: string | null;
  number: number;
  status: string;
  season: string;
};
type Board = {
  teamId: string;
  clubId: string;
  teamName: string;
  season: string;
  min: number;
  max: number;
  availableNumbers: number[];
  occupiedNumbers: Array<{ number: number; status: string }>;
  canManage: boolean;
  children: Array<{ playerId: string; playerName: string; allocation: Allocation | null }>;
  allocations: Allocation[];
  teamPlayers: Array<{ id: string; name: string }>;
  history: Array<{ id: string; playerId: string | null; fromNumber: number | null; toNumber: number | null; fromStatus: string | null; toStatus: string; createdAt: string }>;
};

function nextSeasonLabel(season: string): string {
  const startYear = Number(season.slice(0, 4)) + 1;
  return `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}`;
}

function statusLabel(status: string): string {
  if (status === "requested") return "Pending";
  if (status === "reserved") return "Reserved";
  if (status === "approved") return "Taken";
  return status;
}

export default function SquadNumbersPage() {
  const { user, hasRole, isClubManager } = useAuth();
  const { toast } = useToast();
  const season = getCurrentSeason();
  const search = useSearch();
  const requestedTeamId = new URLSearchParams(search).get("teamId") || "";
  const [selectedTeamId, setSelectedTeamId] = useState<string>(requestedTeamId);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>("");
  const [reserveNumber, setReserveNumber] = useState("");
  const [amendNumbers, setAmendNumbers] = useState<Record<string, string>>({});
  const [assignPlayers, setAssignPlayers] = useState<Record<string, string>>({});
  const [pickerQuery, setPickerQuery] = useState("");
  const [pendingNumber, setPendingNumber] = useState<number | null>(null);
  const [rangeMin, setRangeMin] = useState("1");
  const [rangeMax, setRangeMax] = useState("99");

  const teamsQuery = useQuery<{ success: boolean; teams: TeamOption[] }>({
    queryKey: ["/api/squad-numbers/teams"],
  });
  const teams = teamsQuery.data?.teams ?? [];
  const teamId = selectedTeamId || teams[0]?.id || "";

  useEffect(() => {
    if (requestedTeamId) setSelectedTeamId(requestedTeamId);
  }, [requestedTeamId]);

  const boardQuery = useQuery<{ success: boolean; board: Board }>({
    queryKey: ["/api/teams", teamId, "squad-numbers"],
    enabled: Boolean(teamId),
  });
  const board = boardQuery.data?.board;
  const children = board?.children ?? [];
  const playerId = selectedPlayerId || children[0]?.playerId || "";
  const selectedChild = children.find((child) => child.playerId === playerId);

  const clubId = user?.activeClubId || user?.clubId;
  const rangeQuery = useQuery<{ success: boolean; range: { min: number; max: number } }>({
    queryKey: ["/api/clubs", clubId, "squad-number-range"],
    enabled: Boolean(clubId && isClubManager),
  });

  useEffect(() => {
    if (!rangeQuery.data?.range) return;
    setRangeMin(String(rangeQuery.data.range.min));
    setRangeMax(String(rangeQuery.data.range.max));
  }, [rangeQuery.data?.range]);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["/api/teams", teamId, "squad-numbers"] });
    await queryClient.invalidateQueries({ queryKey: ["/api/squad-numbers/teams"] });
  };

  const requestMutation = useMutation({
    mutationFn: async (number: number) => {
      const response = await apiRequest("POST", `/api/players/${playerId}/squad-number-requests`, { number, season });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.allocation;
    },
    onSuccess: async (allocation) => {
      toast({ title: "Number requested", description: `Squad number ${allocation.number} is waiting for staff approval.` });
      setPendingNumber(null);
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not request number", description: error.message }),
  });

  const reserveMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/teams/${teamId}/squad-numbers/reserve`, {
        number: Number(reserveNumber),
        season,
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.allocation;
    },
    onSuccess: async (allocation) => {
      toast({ title: "Number reserved", description: `Squad number ${allocation.number} is now reserved.` });
      setReserveNumber("");
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not reserve number", description: error.message }),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ path, body }: { path: string; body?: unknown }) => {
      const response = await apiRequest("POST", path, body ?? {});
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.allocation;
    },
    onSuccess: async () => {
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Squad number update failed", description: error.message }),
  });

  const rangeMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PUT", `/api/clubs/${clubId}/squad-number-range`, {
        min: Number(rangeMin),
        max: Number(rangeMax),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.range;
    },
    onSuccess: async () => {
      toast({ title: "Range updated", description: "The club squad-number range has been saved." });
      await queryClient.invalidateQueries({ queryKey: ["/api/clubs", clubId, "squad-number-range"] });
      await invalidate();
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not update range", description: error.message }),
  });

  const pending = useMemo(
    () => (board?.allocations ?? []).filter((row) => row.status === "requested"),
    [board],
  );

  const occupiedByNumber = useMemo(() => {
    const map = new Map<number, string>();
    for (const row of board?.occupiedNumbers ?? []) map.set(row.number, row.status);
    return map;
  }, [board]);

  const pickerNumbers = useMemo(() => {
    if (!board) return [];
    const query = pickerQuery.trim();
    const numbers = [];
    for (let number = board.min; number <= board.max; number += 1) {
      if (query && !String(number).includes(query)) continue;
      numbers.push(number);
    }
    return numbers;
  }, [board, pickerQuery]);

  const allocatedPlayerIds = new Set((board?.allocations ?? []).filter((row) => row.playerId && ["requested", "reserved", "approved"].includes(row.status)).map((row) => row.playerId));
  const carrySeason = nextSeasonLabel(board?.season || season);

  return (
    <div className="space-y-6" data-testid="squad-numbers-page">
      <div>
        <h1 className="text-2xl font-bold" data-testid="heading-squad-numbers">Squad numbers</h1>
        <p className="text-sm text-muted-foreground">
          Season {board?.season || season}. Numbers are unique for each team and season. The club range is {board?.min ?? 1}–{board?.max ?? 99}.
        </p>
      </div>

      {teams.length > 1 && (
        <div className="max-w-sm space-y-2">
          <Label htmlFor="squad-team">Team</Label>
          <select
            id="squad-team"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={teamId}
            onChange={(event) => setSelectedTeamId(event.target.value)}
            data-testid="select-squad-team"
          >
            {teams.map((team) => (
              <option key={team.id} value={team.id}>{team.name}</option>
            ))}
          </select>
        </div>
      )}

      {boardQuery.isLoading || teamsQuery.isLoading ? (
        <p className="text-muted-foreground">Loading squad numbers…</p>
      ) : !board ? (
        <p className="text-muted-foreground">No team is available for squad numbers yet.</p>
      ) : (
        <>
          {hasRole("parent") && children.length > 0 && (
            <Card data-testid="card-parent-squad-numbers">
              <CardHeader>
                <CardTitle>Request a number</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {children.length > 1 && (
                  <select
                    className="h-10 w-full max-w-sm rounded-md border border-input bg-background px-3 text-sm"
                    value={playerId}
                    onChange={(event) => {
                      setSelectedPlayerId(event.target.value);
                      setPendingNumber(null);
                    }}
                    data-testid="select-squad-child"
                  >
                    {children.map((child) => (
                      <option key={child.playerId} value={child.playerId}>{child.playerName}</option>
                    ))}
                  </select>
                )}
                <p data-testid="text-child-squad-status">
                  {selectedChild?.playerName}: {selectedChild?.allocation
                    ? `number ${selectedChild.allocation.number} (${selectedChild.allocation.status})`
                    : "no number requested yet"}
                </p>
                <div className="space-y-2">
                  <Label htmlFor="squad-number-search">Search numbers</Label>
                  <Input
                    id="squad-number-search"
                    value={pickerQuery}
                    onChange={(event) => setPickerQuery(event.target.value)}
                    placeholder={`Search ${board.min}–${board.max}`}
                    data-testid="input-search-squad-numbers"
                  />
                </div>
                <div className="max-h-64 overflow-y-auto rounded-md border" data-testid="list-available-squad-numbers">
                  {pickerNumbers.map((number) => {
                    const occupied = occupiedByNumber.get(number);
                    const available = !occupied;
                    return (
                      <button
                        key={number}
                        type="button"
                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${pendingNumber === number ? "bg-primary/10" : "hover:bg-muted/50"}`}
                        disabled={!available || !playerId || Boolean(selectedChild?.allocation) || requestMutation.isPending}
                        onClick={() => setPendingNumber(number)}
                        data-testid={`button-request-squad-number-${number}`}
                      >
                        <span className="font-medium">#{number}</span>
                        <Badge variant={available ? "secondary" : "outline"}>{available ? "Available" : statusLabel(occupied)}</Badge>
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm text-muted-foreground">
                    {pendingNumber ? `Selected number ${pendingNumber}. Confirm to send the request.` : "Choose an available number, then confirm."}
                  </p>
                  <Button
                    onClick={() => pendingNumber && requestMutation.mutate(pendingNumber)}
                    disabled={!pendingNumber || Boolean(selectedChild?.allocation) || requestMutation.isPending}
                    data-testid="button-confirm-squad-number"
                  >
                    Confirm request
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {board.canManage && (
            <Card data-testid="card-staff-squad-numbers">
              <CardHeader>
                <CardTitle>Staff allocation</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <Label htmlFor="reserve-number">Reserve a number</Label>
                    <Input
                      id="reserve-number"
                      value={reserveNumber}
                      onChange={(event) => setReserveNumber(event.target.value)}
                      className="w-28"
                      data-testid="input-reserve-squad-number"
                    />
                  </div>
                  <Button
                    onClick={() => reserveMutation.mutate()}
                    disabled={!reserveNumber || reserveMutation.isPending}
                    data-testid="button-reserve-squad-number"
                  >
                    Reserve
                  </Button>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium">Pending requests</p>
                  {pending.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No pending requests.</p>
                  ) : pending.map((row) => (
                    <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3" data-testid={`pending-squad-request-${row.id}`}>
                      <p>{row.playerName || "Player"} requested {row.number}</p>
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => actionMutation.mutate({ path: `/api/squad-numbers/${row.id}/approve` })} data-testid={`button-approve-squad-number-${row.number}`}>
                          Approve
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ path: `/api/squad-numbers/${row.id}/reject` })}>
                          Reject
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium">Current allocations</p>
                  {(board.allocations.filter((row) => ["requested", "reserved", "approved"].includes(row.status))).map((row) => (
                    <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3" data-testid={`squad-allocation-${row.number}`}>
                      <div className="flex items-center gap-2">
                        <Badge>{row.number}</Badge>
                        <span>{row.playerName || "Reserved"}</span>
                        <Badge variant="secondary">{row.status}</Badge>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {row.status === "reserved" && !row.playerId && (
                          <>
                            <select
                              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                              value={assignPlayers[row.id] || ""}
                              onChange={(event) => setAssignPlayers((current) => ({ ...current, [row.id]: event.target.value }))}
                              data-testid={`select-assign-squad-number-${row.number}`}
                            >
                              <option value="">Attach a child</option>
                              {(board.teamPlayers ?? []).filter((player) => !allocatedPlayerIds.has(player.id)).map((player) => (
                                <option key={player.id} value={player.id}>{player.name}</option>
                              ))}
                            </select>
                            <Button
                              size="sm"
                              disabled={!assignPlayers[row.id]}
                              onClick={() => actionMutation.mutate({ path: `/api/squad-numbers/${row.id}/assign`, body: { playerId: assignPlayers[row.id] } })}
                              data-testid={`button-assign-squad-number-${row.number}`}
                            >
                              Attach
                            </Button>
                          </>
                        )}
                        {row.status === "reserved" && row.playerId && (
                          <Button size="sm" onClick={() => actionMutation.mutate({ path: `/api/squad-numbers/${row.id}/approve` })}>
                            Approve
                          </Button>
                        )}
                        <Input
                          className="w-20"
                          placeholder="New #"
                          value={amendNumbers[row.id] ?? ""}
                          onChange={(event) => setAmendNumbers((current) => ({ ...current, [row.id]: event.target.value }))}
                          data-testid={`input-amend-squad-number-${row.number}`}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => actionMutation.mutate({ path: `/api/squad-numbers/${row.id}/amend`, body: { number: Number(amendNumbers[row.id]) } })}
                          data-testid={`button-amend-squad-number-${row.number}`}
                        >
                          Amend
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => actionMutation.mutate({ path: `/api/squad-numbers/${row.id}/release` })}
                          data-testid={`button-release-squad-number-${row.number}`}
                        >
                          Release
                        </Button>
                        {row.status === "approved" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => actionMutation.mutate({ path: `/api/squad-numbers/${row.id}/carry-over` })}
                            data-testid={`button-carry-over-squad-number-${row.number}`}
                          >
                            Carry over to {carrySeason}
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2" data-testid="squad-number-history">
                  <p className="text-sm font-medium">Allocation history</p>
                  {(board.history ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No allocation history for this season yet.</p>
                  ) : (board.history ?? []).slice(0, 20).map((entry) => (
                    <p key={entry.id} className="text-sm text-muted-foreground">
                      {new Date(entry.createdAt).toLocaleString("en-GB")} · {entry.fromNumber ?? "—"} ({entry.fromStatus || "new"}) → {entry.toNumber ?? "—"} ({entry.toStatus})
                    </p>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {isClubManager && (
            <Card data-testid="card-squad-number-range">
              <CardHeader>
                <CardTitle>Club number range</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap items-end gap-2">
                <div>
                  <Label htmlFor="range-min">Minimum</Label>
                  <Input id="range-min" className="w-24" value={rangeMin} onChange={(event) => setRangeMin(event.target.value)} />
                </div>
                <div>
                  <Label htmlFor="range-max">Maximum</Label>
                  <Input id="range-max" className="w-24" value={rangeMax} onChange={(event) => setRangeMax(event.target.value)} />
                </div>
                <Button onClick={() => rangeMutation.mutate()} data-testid="button-save-squad-range">Save range</Button>
                {rangeQuery.data?.range && (
                  <p className="text-sm text-muted-foreground">Current range: {rangeQuery.data.range.min}–{rangeQuery.data.range.max}</p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
