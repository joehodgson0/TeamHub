import { useAuth } from "@/hooks/use-auth";
import { isTidiBrand, productShortName } from "@/brand/product";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LogOut } from "lucide-react";
import { displayRoleLabels, displayUserName } from "@shared/display-identity";

export default function Header() {
  const { user, logout } = useAuth();

  const { data: clubResponse } = useQuery<{ success: boolean; club: any }>({
    queryKey: ['/api/clubs', user?.clubId],
    enabled: !!user?.clubId,
  });

  const club = clubResponse?.club;

  return (
    <header className="bg-card border-b border-border h-16 flex items-center justify-between px-6" data-testid="header">
      <div className="flex items-center space-x-4">
        <div className="flex items-center space-x-2">
          {isTidiBrand ? (
            <img src="/crest.webp" alt="" className="h-9 w-8 object-contain" />
          ) : (
            <div className="w-8 h-8 bg-primary rounded-full flex items-center justify-center">
              <span className="text-primary-foreground font-bold">T</span>
            </div>
          )}
          <span className="font-bold text-lg" data-testid="text-app-name">{productShortName}</span>
        </div>
        {club && (
          <div className="text-sm text-muted-foreground" data-testid="text-club-name">
            {club.name}
          </div>
        )}
      </div>
      
      <div className="flex items-center space-x-4">
        <div className="flex items-center space-x-2 text-sm">
          <Badge variant="secondary" className="bg-primary/10 text-primary" data-testid="badge-user-role">
            {displayRoleLabels(user?.roles)}
          </Badge>
          <span data-testid="text-user-name">{displayUserName(user)}</span>
          <span className="text-muted-foreground" data-testid="text-user-email">{user?.email}</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={logout}
          className="text-muted-foreground hover:text-foreground"
          data-testid="button-logout"
        >
          <LogOut className="w-4 h-4" />
        </Button>
      </div>
    </header>
  );
}
