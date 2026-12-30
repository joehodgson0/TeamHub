import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { isTidiBrand } from "@/brand/product";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import {
  LayoutDashboard,
  Building,
  Calendar,
  Megaphone,
  Inbox,
  Settings,
  PoundSterling,
  Receipt,
  ShieldCheck,
  ClipboardList,
  FileText,
  Users,
  Hash,
  BadgePoundSterling,
  LayoutList,
} from "lucide-react";

const navigationItems = [
  { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["coach", "parent"] },
  { path: "/administration", label: "Administration", icon: LayoutList, roles: ["coach", "admin", "clubManager", "finance"] },
  { path: "/club", label: "Club Admin", icon: Building, roles: ["admin"] },
  { path: "/team", label: "Team", icon: Users, roles: ["coach", "parent"] },
  { path: "/events", label: "Events", icon: Calendar, roles: ["coach", "parent", "clubManager"] },
  { path: "/squad-numbers", label: "Squad numbers", icon: Hash, roles: ["coach", "parent", "clubManager", "admin"] },
  { path: "/memberships", label: "Memberships", icon: BadgePoundSterling, roles: ["parent", "admin", "clubManager"] },
  { path: "/fees", label: "Fees", icon: PoundSterling, roles: ["coach", "parent", "admin", "clubManager", "finance"] },
  { path: "/payments", label: "Payments", icon: Receipt, roles: ["coach", "parent", "admin", "clubManager"] },
  { path: "/club-manager/status", label: "Manager access", icon: ShieldCheck, roles: ["coach", "parent", "admin", "clubManager"] },
  { path: "/policies", label: "Policies", icon: FileText, roles: ["admin", "clubManager"] },
  { path: "/dependents", label: "Dependents", icon: ClipboardList, roles: ["parent"] },
  { path: "/posts", label: "Posts", icon: Megaphone, roles: ["coach", "parent"] },
  { path: "/messages", label: "Messages", icon: Inbox, roles: ["coach", "parent", "admin", "clubManager", "finance"] },
  { path: "/settings", label: "Settings", icon: Settings, roles: ["coach", "parent"] },
];

export default function Sidebar() {
  const [location, setLocation] = useLocation();
  const { user, hasRole, switchActiveClub } = useAuth();
  const unreadQuery = useQuery<{ success: boolean; unreadCount: number }>({
    queryKey: ["/api/messages/unread-count"],
    enabled: Boolean(user),
  });
  const unreadCount = unreadQuery.data?.unreadCount ?? 0;

  const isActive = (path: string) => {
    if (path === "/dashboard") {
      return location === "/" || location === "/dashboard";
    }
    return location === path;
  };

  return (
    <aside className="w-64 bg-card border-r border-border min-h-[calc(100vh-4rem)]" data-testid="sidebar">
      <nav className="p-4 space-y-2">
        {(user?.clubMemberships?.length || 0) > 1 && (
          <div className="mb-4 space-y-2 border-b border-border pb-4">
            <label htmlFor="active-club" className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Active club</label>
            <select
              id="active-club"
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={user?.activeClubId || user?.clubId || ""}
              onChange={(event) => {
                switchActiveClub(event.target.value).catch(() => {
                  window.alert("Could not switch clubs. Please try again.");
                });
              }}
            >
              {user?.clubMemberships?.map((membership) => (
                <option key={membership.clubId} value={membership.clubId}>{membership.clubName}</option>
              ))}
            </select>
          </div>
        )}
        {isTidiBrand && (
          <Button
            variant="ghost"
            className="w-full justify-start px-3"
            onClick={() => setLocation("/home")}
          >
            Academy site
          </Button>
        )}
        {navigationItems
          .filter((item) => item.roles.some(role => hasRole(role as "coach" | "parent" | "admin" | "clubManager" | "finance")))
          .map((item) => {
          const Icon = item.icon;
          return (
            <Button
              key={item.path}
              variant="ghost"
              className={cn(
                "w-full justify-start text-left px-3 py-2 h-auto",
                isActive(item.path) && "bg-primary/10 text-primary"
              )}
              onClick={() => setLocation(item.path)}
              data-testid={`nav-${item.label.toLowerCase()}`}
            >
              <Icon className="w-4 h-4 mr-3" />
              {item.label}
              {item.path === "/messages" && unreadCount > 0 && (
                <Badge className="ml-auto" data-testid="badge-unread-count">{unreadCount}</Badge>
              )}
            </Button>
          );
        })}
      </nav>
    </aside>
  );
}
