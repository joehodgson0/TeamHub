import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { isTidiBrand } from "@/brand/product";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { canSeeNavItem } from "@shared/staff-permissions";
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
  UserCog,
  ShoppingBag,
  Shirt,
  Package,
} from "lucide-react";

const navigationItems = [
  { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { path: "/administration", label: "Administration", icon: LayoutList },
  { path: "/staff", label: "Staff roles", icon: UserCog },
  { path: "/club", label: "Club Admin", icon: Building },
  { path: "/team", label: "Team", icon: Users },
  { path: "/events", label: "Events", icon: Calendar },
  { path: "/squad-numbers", label: "Squad numbers", icon: Hash },
  { path: "/memberships", label: "Memberships", icon: BadgePoundSterling },
  { path: "/kit-shop", label: "Kit shop", icon: ShoppingBag },
  { path: "/kit-catalogue", label: "Kit catalogue", icon: Shirt },
  { path: "/kit-orders", label: "Kit orders", icon: Package },
  { path: "/fees", label: "Fees", icon: PoundSterling },
  { path: "/payments", label: "Payments", icon: Receipt },
  { path: "/club-manager/status", label: "Manager access", icon: ShieldCheck },
  { path: "/policies", label: "Policies", icon: FileText },
  { path: "/dependents", label: "Dependents", icon: ClipboardList },
  { path: "/posts", label: "Posts", icon: Megaphone },
  { path: "/messages", label: "Messages", icon: Inbox },
  { path: "/settings", label: "Settings", icon: Settings },
];

export default function Sidebar() {
  const [location, setLocation] = useLocation();
  const { user, switchActiveClub } = useAuth();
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
          .filter((item) => canSeeNavItem(item.path, user?.roles))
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
