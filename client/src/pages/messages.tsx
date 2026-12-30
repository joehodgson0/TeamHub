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

type InboxItem = {
  id: string;
  kind: "general" | "urgent" | "reminder" | "attendance_request";
  title: string;
  unread: boolean;
  senderName: string;
  sentAt: string | null;
};

type MessageView = {
  id: string;
  kind: InboxItem["kind"];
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

function kindLabel(kind: InboxItem["kind"]) {
  if (kind === "urgent") return "Urgent alert";
  if (kind === "reminder") return "Reminder";
  if (kind === "attendance_request") return "Attendance request";
  return "General";
}

function formatWhen(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export default function MessagesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const canCompose = canSendAnyClubMessage(user?.roles);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"inbox" | "sent" | "compose">(canCompose ? "inbox" : "inbox");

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
  const detailQuery = useQuery<{ success: boolean; message: MessageView }>({
    queryKey: ["/api/messages", selectedId || ""],
    enabled: Boolean(selectedId),
  });

  const inbox = inboxQuery.data?.messages ?? [];
  const sent = sentQuery.data?.messages ?? [];
  const options = optionsQuery.data?.options;
  const selected = detailQuery.data?.message;

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("POST", `/api/messages/${id}/read`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/messages/inbox"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/messages/unread-count"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/messages", selectedId || ""] });
    },
  });

  async function openMessage(id: string, unread: boolean) {
    setSelectedId(id);
    setTab("inbox");
    if (unread) {
      try {
        await markRead.mutateAsync(id);
      } catch {
        toast({ title: "Could not mark the message as read", variant: "destructive" });
      }
    }
  }

  return (
    <div className="space-y-6" data-testid="messages-page">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="heading-messages">Messages</h1>
          <p className="text-sm text-muted-foreground">Club alerts, reminders and attendance requests for your family or teams.</p>
        </div>
        {canCompose && (
          <Button onClick={() => { setTab("compose"); setSelectedId(null); }} data-testid="button-compose-message">
            New message
          </Button>
        )}
      </div>

      <div className="flex gap-2">
        <Button variant={tab === "inbox" ? "default" : "outline"} onClick={() => setTab("inbox")} data-testid="tab-inbox">
          Inbox
        </Button>
        {canCompose && (
          <Button variant={tab === "sent" ? "default" : "outline"} onClick={() => setTab("sent")} data-testid="tab-sent">
            Sent
          </Button>
        )}
      </div>

      {tab === "compose" && canCompose && options && (
        <ComposeForm
          options={options}
          clubId={user?.activeClubId || user?.clubId || ""}
          onSent={async () => {
            setTab("sent");
            await queryClient.invalidateQueries({ queryKey: ["/api/messages/sent"] });
            toast({ title: "Message sent" });
          }}
        />
      )}

      {tab !== "compose" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(280px,360px)_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>{tab === "sent" ? "Sent messages" : "Inbox"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {tab === "inbox" && inbox.length === 0 && (
                <p className="text-sm text-muted-foreground">No messages yet.</p>
              )}
              {tab === "inbox" && inbox.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openMessage(item.id, item.unread)}
                  className={`w-full rounded-md border p-3 text-left ${item.kind === "urgent" ? "border-red-300 bg-red-50" : "border-border"} ${selectedId === item.id ? "ring-2 ring-primary" : ""}`}
                  data-testid={`inbox-item-${item.id}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-medium ${item.unread ? "text-foreground" : "text-muted-foreground"}`}>{item.title}</span>
                    {item.unread && <Badge data-testid="badge-unread">Unread</Badge>}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{kindLabel(item.kind)}</span>
                    <span>{item.senderName}</span>
                    <span>{formatWhen(item.sentAt)}</span>
                  </div>
                </button>
              ))}
              {tab === "sent" && sent.length === 0 && (
                <p className="text-sm text-muted-foreground">You have not sent any messages yet.</p>
              )}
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
  const [kind, setKind] = useState<InboxItem["kind"]>("general");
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
        <CardTitle>Send a targeted message</CardTitle>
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
                onChange={(event) => setKind(event.target.value as InboxItem["kind"])}
                data-testid="select-message-kind"
              >
                <option value="general">General</option>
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
