import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Inbox } from "lucide-react";
import { format } from "date-fns";
import { Link } from "wouter";

type FeedItem = {
  id: string;
  title: string;
  body: string;
  senderName: string;
  sentAt: string | null;
  createdAt: string;
  unread: boolean;
};

export default function RecentMessagesWidget() {
  const { data } = useQuery<{ success: boolean; messages: FeedItem[] }>({
    queryKey: ["/api/messages/feed", "all", ""],
    queryFn: async () => {
      const response = await fetch("/api/messages/feed?scope=all", { credentials: "include" });
      if (!response.ok) throw new Error("Could not load recent messages");
      return response.json();
    },
  });

  const messages = (data?.messages ?? []).slice(0, 3);

  return (
    <Card data-testid="widget-recent-messages">
      <CardHeader>
        <CardTitle className="flex items-center space-x-2">
          <Inbox className="w-5 h-5 text-primary" />
          <span>Recent messages</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {messages.length === 0 ? (
            <div className="text-center py-6 text-muted-foreground">
              <Inbox className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">No recent messages</p>
            </div>
          ) : (
            messages.map((message) => (
              <Link key={message.id} href="/messages" className="block border-l-4 border-primary pl-3 py-2" data-testid={`message-${message.id}`}>
                <p className="text-sm font-medium">{message.title}</p>
                <p className="text-xs text-muted-foreground">{message.body.slice(0, 60)}{message.body.length > 60 ? "..." : ""}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  By {message.senderName} • {format(new Date(message.sentAt || message.createdAt), "MMM d")}
                  {message.unread ? " • Unread" : ""}
                </p>
              </Link>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
