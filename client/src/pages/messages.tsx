import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { canSendAnyClubMessage } from "@shared/staff-permissions";
import { POST_LIKE_MESSAGE_KINDS } from "@shared/schema";

type MessageKind =
  | "general"
  | "urgent"
  | "reminder"
  | "attendance_request"
  | "team_update"
  | "match_report"
  | "kit_notice"
  | "event_notice";

type InboxItem = {
  id: string;
  kind: MessageKind;
  title: string;
  unread: boolean;
  senderName: string;
  sentAt: string | null;
  body?: string;
  audienceType?: "club" | "teams" | "children" | "package";
  teamIds?: string[];
};

type MessageView = {
  id: string;
  kind: MessageKind;
  title: string;
  body: string;
  unread: boolean;
  senderName: string;
  policyTitle: string | null;
  linkUrl: string | null;
  linkLabel: string | null;
  event: { id: string; type: string; startTime: string; location: string } | null;
};

type SentItem = MessageView & {
  status: string;
  recipientCount: number;
  unreadCount: number;
  delivery: { queued: number; sent: number; failed: number; read: number };
};

type ComposeOptions = {
  canSendClubWide: boolean;
  canTargetChildren: boolean;
  canTargetPackage: boolean;
  canAttachPolicy: boolean;
  teams: Array<{ id: string; name: string }>;
  players: Array<{ id: string; name: string; teamId: string }>;
  packages: Array<{ id: string; title: string; status: string }>;
  policies: Array<{ id: string; title: string }>;
  events: Array<{ id: string; type: string; startTime: string; location: string; name: string | null; opponent: string | null }>;
};

type FeedScope = "all" | "club" | "team";

function kindLabel(kind: MessageKind) {
  if (kind === "urgent") return "Urgent alert";
  if (kind === "reminder") return "Reminder";
  if (kind === "attendance_request") return "Attendance request";
  if (kind === "team_update") return "Team update";
  if (kind === "match_report") return "Match report";
  if (kind === "kit_notice") return "Kit notice";
  if (kind === "event_notice") return "Event notice";
  return "General";
}

function formatWhen(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

function defaultEmailForKind(kind: MessageKind) {
  return !(POST_LIKE_MESSAGE_KINDS as readonly string[]).includes(kind);
}

export default function MessagesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const canCompose = canSendAnyClubMessage(user?.roles);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"inbox" | "feed" | "sent" | "compose">("inbox");
  const [feedScope, setFeedScope] = useState<FeedScope>("all");
  const [feedTeamId, setFeedTeamId] = useState("");

  const inboxQuery = useQuery<{ success: boolean; messages: InboxItem[] }>({
    queryKey: ["/api/messages/inbox"],
  });
  const sentQuery = useQuery<{ success: boolean; messages: SentItem[] }>({
    queryKey: ["/api/messages/sent"],
    enabled: canCompose,
  });
  const optionsQuery = useQuery<{ success: boolean; options: ComposeOptions }>({
    queryKey: ["/api/messages/compose-options"],
    enabled: canCompose,
  });
  const playersQuery = useQuery<{ success: boolean; players: Array<{ teamId: string }> }>({
    queryKey: ["/api/players/parent", user?.id],
    enabled: Boolean(user?.id) && Boolean(user?.roles?.includes("parent")),
  });
  const teamsQuery = useQuery<{ success: boolean; teams: Array<{ id: string; name: string }> }>({
    queryKey: ["/api/teams/club", user?.clubId],
    enabled: Boolean(user?.clubId),
  });
  const feedQuery = useQuery<{ success: boolean; messages: InboxItem[] }>({
    queryKey: ["/api/messages/feed", feedScope, feedTeamId],
    queryFn: async () => {
      const params = new URLSearchParams({ scope: feedScope });
      if (feedScope === "team" && feedTeamId) params.set("teamId", feedTeamId);
      const response = await fetch(`/api/messages/feed?${params.toString()}`, { credentials: "include" });
      if (!response.ok) throw new Error("Could not load the message feed");
      return response.json();
    },
    enabled: tab === "feed" && (feedScope !== "team" || Boolean(feedTeamId)),
  });
  const detailQuery = useQuery<{ success: boolean; message: MessageView }>({
    queryKey: ["/api/messages", selectedId || ""],
    enabled: Boolean(selectedId),
  });

  const inbox = inboxQuery.data?.messages ?? [];
  const sent = sentQuery.data?.messages ?? [];
  const feed = feedQuery.data?.messages ?? [];
  const options = optionsQuery.data?.options;
  const selected = detailQuery.data?.message;

  const feedTeams = useMemo(() => {
    const clubTeams = teamsQuery.data?.teams ?? [];
    if (canCompose && options?.teams?.length) return options.teams;
    if (user?.roles?.includes("coach") && user.teamIds?.length) {
      return clubTeams.filter((team) => user.teamIds?.includes(team.id));
    }
    const parentTeamIds = new Set((playersQuery.data?.players ?? []).map((player) => player.teamId));
    if (parentTeamIds.size > 0) return clubTeams.filter((team) => parentTeamIds.has(team.id));
    return clubTeams;
  }, [canCompose, options?.teams, playersQuery.data?.players, teamsQuery.data?.teams, user?.roles, user?.teamIds]);

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("POST", `/api/messages/${id}/read`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/messages/inbox"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/messages/unread-count"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/messages", selectedId || ""] });
      await queryClient.invalidateQueries({ queryKey: ["/api/messages/feed"] });
    },
  });

  async function openMessage(id: string, unread: boolean) {
    setSelectedId(id);
    if (unread) {
      try {
        await markRead.mutateAsync(id);
      } catch {
        toast({ title: "Could not mark the message as read", variant: "destructive" });
      }
    }
  }

  const listItems = tab === "sent" ? sent : tab === "feed" ? feed : inbox;

  return (
    <div className="space-y-6" data-testid="messages-page">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="heading-messages">Messages</h1>
          <p className="text-sm text-muted-foreground">
            One inbox for club notices, team updates, match reports, kit notes and attendance requests.
          </p>
        </div>
        {canCompose && (
          <Button onClick={() => { setTab("compose"); setSelectedId(null); }} data-testid="button-compose-message">
            New message
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant={tab === "inbox" ? "default" : "outline"} onClick={() => setTab("inbox")} data-testid="tab-inbox">
          Inbox
        </Button>
        <Button variant={tab === "feed" ? "default" : "outline"} onClick={() => setTab("feed")} data-testid="tab-feed">
          Team and club feed
        </Button>
        {canCompose && (
          <Button variant={tab === "sent" ? "default" : "outline"} onClick={() => setTab("sent")} data-testid="tab-sent">
            Sent
          </Button>
        )}
      </div>

      {tab === "feed" && (
        <div className="flex flex-wrap items-center gap-2" data-testid="feed-filters">
          <Button variant={feedScope === "all" ? "default" : "outline"} onClick={() => setFeedScope("all")} data-testid="feed-scope-all">
            All updates
          </Button>
          <Button variant={feedScope === "club" ? "default" : "outline"} onClick={() => setFeedScope("club")} data-testid="feed-scope-club">
            Club
          </Button>
          <Button
            variant={feedScope === "team" ? "default" : "outline"}
            onClick={() => {
              setFeedScope("team");
              if (!feedTeamId && feedTeams[0]) setFeedTeamId(feedTeams[0].id);
            }}
            data-testid="feed-scope-team"
          >
            Team
          </Button>
          {feedScope === "team" && (
            <select
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={feedTeamId}
              onChange={(event) => setFeedTeamId(event.target.value)}
              data-testid="select-feed-team"
            >
              <option value="">Select a team</option>
              {feedTeams.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </select>
          )}
        </div>
      )}

      {tab === "compose" && canCompose && options && (
        <ComposeForm
          options={options}
          clubId={user?.activeClubId || user?.clubId || ""}
          onSent={async () => {
            setTab("sent");
            await queryClient.invalidateQueries({ queryKey: ["/api/messages/sent"] });
            await queryClient.invalidateQueries({ queryKey: ["/api/messages/feed"] });
            toast({ title: "Message sent" });
          }}
        />
      )}

      {tab !== "compose" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(280px,360px)_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>{tab === "sent" ? "Sent messages" : tab === "feed" ? "Timeline" : "Inbox"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {listItems.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {tab === "feed" ? "No updates in this feed yet." : tab === "sent" ? "You have not sent any messages yet." : "No messages yet."}
                </p>
              )}
              {tab !== "sent" && (tab === "feed" ? feed : inbox).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openMessage(item.id, item.unread)}
                  className={`w-full rounded-md border p-3 text-left ${item.kind === "urgent" ? "border-red-300 bg-red-50" : "border-border"} ${selectedId === item.id ? "ring-2 ring-primary" : ""}`}
                  data-testid={`${tab === "feed" ? "feed" : "inbox"}-item-${item.id}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-medium ${item.unread ? "text-foreground" : "text-muted-foreground"}`}>{item.title}</span>
                    {item.unread && <Badge data-testid="badge-unread">Unread</Badge>}
                  </div>
                  {tab === "feed" && item.body && (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{item.body}</p>
                  )}
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{kindLabel(item.kind)}</span>
                    <span>{item.senderName}</span>
                    <span>{formatWhen(item.sentAt)}</span>
                  </div>
                </button>
              ))}
              {tab === "sent" && sent.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full rounded-md border p-3 text-left ${item.kind === "urgent" ? "border-red-300 bg-red-50" : "border-border"}`}
                  data-testid={`sent-item-${item.id}`}
                >
                  <div className="font-medium">{item.title}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {kindLabel(item.kind)} · {item.status} · {item.recipientCount} recipients · {item.unreadCount} unread
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>

          <Card data-testid="message-detail">
            <CardHeader>
              <CardTitle>{selected ? selected.title : "Select a message"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!selected && <p className="text-sm text-muted-foreground">Choose a message to read it.</p>}
              {selected && (
                <>
                  {selected.kind === "urgent" && (
                    <div className="rounded-md border border-red-400 bg-red-100 px-3 py-2 text-sm font-semibold text-red-800" data-testid="banner-urgent">
                      Urgent alert
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
                    <Badge variant="secondary">{kindLabel(selected.kind)}</Badge>
                    <span>From {selected.senderName}</span>
                  </div>
                  <p className="whitespace-pre-wrap" data-testid="message-body">{selected.body}</p>
                  {selected.policyTitle && (
                    <p className="text-sm">Attached policy: <a className="underline" href="/policies">{selected.policyTitle}</a></p>
                  )}
                  {selected.linkUrl && (
                    <p className="text-sm">
                      <a className="underline" href={selected.linkUrl} target="_blank" rel="noreferrer">
                        {selected.linkLabel || selected.linkUrl}
                      </a>
                    </p>
                  )}
                  {selected.event && (
                    <p className="text-sm">
                      Linked event: {selected.event.type} at {selected.event.location} on {formatWhen(selected.event.startTime)}.{" "}
                      <a className="underline" href="/events">Open calendar</a>
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function ComposeForm({
  options,
  clubId,
  onSent,
}: {
  options: ComposeOptions;
  clubId: string;
  onSent: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [kind, setKind] = useState<MessageKind>("general");
  const [audienceType, setAudienceType] = useState<"club" | "teams" | "children" | "package">(
    options.canSendClubWide ? "club" : options.teams.length > 0 ? "teams" : options.canTargetChildren ? "children" : "package",
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [playerIds, setPlayerIds] = useState<string[]>([]);
  const [packageId, setPackageId] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [eventId, setEventId] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [sendEmail, setSendEmail] = useState(defaultEmailForKind("general"));
  const [sending, setSending] = useState(false);

  const audienceChoices = useMemo(() => {
    const choices: Array<{ id: typeof audienceType; label: string }> = [];
    if (options.canSendClubWide) choices.push({ id: "club", label: "Whole club" });
    choices.push({ id: "teams", label: "One or more teams" });
    if (options.canTargetChildren) choices.push({ id: "children", label: "Specific children" });
    if (options.canTargetPackage) choices.push({ id: "package", label: "Membership package" });
    return choices;
  }, [options]);

  function toggle(list: string[], value: string, setter: (next: string[]) => void) {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    try {
      await apiRequest("POST", "/api/messages", {
        clubId,
        kind,
        title,
        body,
        audienceType,
        teamIds: audienceType === "teams" ? teamIds : undefined,
        playerIds: audienceType === "children" ? playerIds : undefined,
        packageId: audienceType === "package" ? packageId : undefined,
        policyId: policyId || undefined,
        linkUrl: linkUrl || undefined,
        linkLabel: linkLabel || undefined,
        eventId: eventId || undefined,
        scheduledAt: kind === "reminder" && scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        sendEmail,
      });
      setTitle("");
      setBody("");
      await onSent();
    } catch (error: any) {
      toast({ title: error?.message || "Could not send the message", variant: "destructive" });
    } finally {
      setSending(false);
    }
  }

  return (
    <Card data-testid="compose-message-form">
      <CardHeader>
        <CardTitle>Send a club or team message</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="message-kind">Message kind</Label>
              <select
                id="message-kind"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as MessageKind;
                  setKind(next);
                  setSendEmail(defaultEmailForKind(next));
                  if (next === "match_report" || next === "team_update" || next === "kit_notice" || next === "event_notice") {
                    setAudienceType(options.canSendClubWide && next !== "match_report" && next !== "team_update" ? audienceType : "teams");
                  }
                }}
                data-testid="select-message-kind"
              >
                <option value="general">General</option>
                <option value="team_update">Team update</option>
                <option value="match_report">Match report</option>
                <option value="kit_notice">Kit notice</option>
                <option value="event_notice">Event notice</option>
                <option value="urgent">Urgent alert</option>
                <option value="reminder">Reminder</option>
                <option value="attendance_request">Attendance request</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="message-audience">Audience</Label>
              <select
                id="message-audience"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={audienceType}
                onChange={(event) => setAudienceType(event.target.value as typeof audienceType)}
                data-testid="select-message-audience"
              >
                {audienceChoices.map((choice) => (
                  <option key={choice.id} value={choice.id}>{choice.label}</option>
                ))}
              </select>
            </div>
          </div>

          {audienceType === "teams" && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Teams</legend>
              {options.teams.map((team) => (
                <label key={team.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={teamIds.includes(team.id)}
                    onCheckedChange={() => toggle(teamIds, team.id, setTeamIds)}
                    data-testid={`checkbox-team-${team.id}`}
                  />
                  {team.name}
                </label>
              ))}
            </fieldset>
          )}

          {audienceType === "children" && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Children</legend>
              {options.players.map((player) => (
                <label key={player.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={playerIds.includes(player.id)}
                    onCheckedChange={() => toggle(playerIds, player.id, setPlayerIds)}
                  />
                  {player.name}
                </label>
              ))}
            </fieldset>
          )}

          {audienceType === "package" && (
            <div className="space-y-2">
              <Label htmlFor="message-package">Membership package</Label>
              <select
                id="message-package"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={packageId}
                onChange={(event) => setPackageId(event.target.value)}
              >
                <option value="">Select a package</option>
                {options.packages.map((pkg) => (
                  <option key={pkg.id} value={pkg.id}>{pkg.title}</option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="message-title">Title</Label>
            <Input id="message-title" value={title} onChange={(event) => setTitle(event.target.value)} required data-testid="input-message-title" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="message-body">Message</Label>
            <Textarea id="message-body" value={body} onChange={(event) => setBody(event.target.value)} required rows={6} data-testid="input-message-body" />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={sendEmail}
              onCheckedChange={(value) => setSendEmail(value === true)}
              data-testid="checkbox-send-email"
            />
            Also send an email copy
          </label>

          {kind === "reminder" && (
            <div className="space-y-2">
              <Label htmlFor="message-schedule">Scheduled send time</Label>
              <Input
                id="message-schedule"
                type="datetime-local"
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
                required
                data-testid="input-message-schedule"
              />
            </div>
          )}

          {(kind === "attendance_request" || options.events.length > 0) && (
            <div className="space-y-2">
              <Label htmlFor="message-event">{kind === "attendance_request" ? "Linked event" : "Linked event (optional)"}</Label>
              <select
                id="message-event"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={eventId}
                onChange={(event) => setEventId(event.target.value)}
                required={kind === "attendance_request"}
                data-testid="select-message-event"
              >
                <option value="">No linked event</option>
                {options.events.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.type} · {item.opponent || item.name || item.location} · {formatWhen(item.startTime)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {options.canAttachPolicy && (
            <div className="space-y-2">
              <Label htmlFor="message-policy">Attach policy document</Label>
              <select
                id="message-policy"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={policyId}
                onChange={(event) => setPolicyId(event.target.value)}
              >
                <option value="">No policy</option>
                {options.policies.map((policy) => (
                  <option key={policy.id} value={policy.id}>{policy.title}</option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="message-link">Link URL</Label>
              <Input id="message-link" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} placeholder="https://" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="message-link-label">Link label</Label>
              <Input id="message-link-label" value={linkLabel} onChange={(event) => setLinkLabel(event.target.value)} />
            </div>
          </div>

          <Button type="submit" disabled={sending} data-testid="button-send-message">
            {sending ? "Sending…" : kind === "reminder" ? "Schedule reminder" : "Send message"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
