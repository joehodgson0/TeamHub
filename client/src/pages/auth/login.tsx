import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Link, useLocation, useSearch } from "wouter";
import { queryClient } from "@/lib/queryClient";
import { authShellClass, isTidiBrand, productName } from "@/brand/product";

export default function Login() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const inviteToken = new URLSearchParams(search).get("invite");
  const sessionExpired = new URLSearchParams(search).get("session-expired") === "1";
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  
  const [formData, setFormData] = useState({
    email: "",
    password: ""
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({
      ...prev,
      [e.target.name]: e.target.value
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          email: formData.email,
          password: formData.password
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        toast({
          title: "Login Failed",
          description: result.error || "Invalid email or password",
          variant: "destructive"
        });
        return;
      }

      toast({
        title: "Success",
        description: "Logged in successfully!"
      });

      // Force refetch of session user data before navigating
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/user-session"] });

      // Wait for the auth state to actually update instead of using fixed delay
      let attempts = 0;
      const maxAttempts = 20; // 2 seconds max wait

      while (attempts < maxAttempts) {
        const authQueryData = queryClient.getQueryData(["/api/auth/user-session"]);
        if (authQueryData) {
          // Auth state has been updated, safe to navigate
          break;
        }
        // Wait 100ms and try again
        await new Promise(resolve => setTimeout(resolve, 100));
        attempts++;
      }

      // Check if user needs to select roles or associate with a club
      const user = result.user;
      if (inviteToken) {
        navigate(`/team-invite?token=${encodeURIComponent(inviteToken)}`);
      } else if (!user.roles || user.roles.length === 0) {
        navigate("/role-selection");
      } else if (user.roles?.includes("finance") && !user.roles.includes("coach") && !user.roles.includes("parent") && !user.roles.includes("clubManager") && !user.roles.includes("admin") && !user.roles.includes("secretary") && !user.roles.includes("director")) {
        navigate("/administration");
      } else if ((user.roles?.includes("secretary") || user.roles?.includes("welfareOfficer") || user.roles?.includes("director") || user.roles?.includes("headCoach")) && !user.roles.includes("parent") && !user.roles.includes("coach") && !user.roles.includes("clubManager")) {
        navigate("/administration");
      } else if (!user.clubId) {
        navigate("/team");
      } else {
        navigate("/dashboard");
      }
    } catch (error: any) {
      toast({
        title: "Connection Error",
        description: "Unable to connect to server. Please try again.",
        variant: "destructive"
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={authShellClass}>
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl text-center">Sign In</CardTitle>
          <CardDescription className="text-center">
            Enter your email and password to access {productName}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sessionExpired && (
            <div
              role="alert"
              className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900"
            >
              Your session expired. Please sign in again.
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                required
                value={formData.email}
                onChange={handleChange}
                data-testid="input-email"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                value={formData.password}
                onChange={handleChange}
                data-testid="input-password"
              />
              <div className="text-right">
                <Link href="/forgot-password" className="text-sm text-primary hover:underline">
                  Forgot password?
                </Link>
              </div>
            </div>

            <Button 
              type="submit" 
              className="w-full" 
              disabled={isLoading}
              data-testid="button-submit"
            >
              {isLoading ? "Signing In..." : "Sign In"}
            </Button>
            
            <div className="text-center space-y-2">
              <Link href={inviteToken ? `/register?invite=${encodeURIComponent(inviteToken)}` : "/register"}>
                <Button variant="link" className="p-0" data-testid="link-register">
                  Don't have an account? Create one
                </Button>
              </Link>
            </div>
            
            {isTidiBrand ? (
              <p className="text-center text-sm text-muted-foreground">
                Google sign-in is not enabled for the TiDI domain yet. Use email and password until Joe confirms the Google setup.
              </p>
            ) : (
            <>
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">
                  Or continue with
                </span>
              </div>
            </div>
            
            <Button 
              type="button"
              variant="outline" 
              className="w-full bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 font-medium flex items-center justify-center gap-3 py-3"
              onClick={() => {
                if (inviteToken) localStorage.setItem("pendingTeamInvite", inviteToken);
                window.location.href = '/api/login';
              }}
              data-testid="button-google-login"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              Continue with Google
            </Button>
            </>
            )}

            <div className="text-center">
              <Link href="/">
                <Button variant="ghost" className="w-full" data-testid="button-back">
                  Back to Home
                </Button>
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
