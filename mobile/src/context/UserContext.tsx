import { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { API_BASE_URL } from '@/lib/config';
import { unregisterPushNotifications } from '@/lib/pushNotifications';
import { queryClient } from '@/lib/queryClient';
import { installSessionFetchInterceptor } from '@/lib/sessionFetch';
import {
  notifySessionExpired,
  registerSessionExpiryHandler,
  resetSessionExpiry,
} from '@/lib/sessionExpiry';

installSessionFetchInterceptor();

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles?: ('coach' | 'parent' | 'admin' | 'clubManager')[];
  clubId?: string;
  activeClubId?: string;
  clubMemberships?: Array<{ clubId: string; clubName: string; roles: ('coach' | 'parent' | 'clubManager')[] }>;
  teamIds?: string[];
}

interface UserContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionExpired: boolean;
  hasRole: (role: 'coach' | 'parent' | 'admin' | 'clubManager') => boolean;
  isCoach: boolean;
  isParent: boolean;
  isAdmin: boolean;
  isClubManager: boolean;
  logout: () => Promise<void>;
  updateUserRoles: (userId: string, roles: ('coach' | 'parent')[]) => Promise<void>;
  setActiveClub: (clubId: string) => Promise<void>;
  refreshUser: () => Promise<void>;
}

const UserContext = createContext<UserContextType | null>(null);

// Store user data in memory for instant access across re-renders
let cachedUser: User | null = null;
let isFetching = false;

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(cachedUser);
  const [isLoading, setIsLoading] = useState(!cachedUser);
  const [sessionExpired, setSessionExpired] = useState(false);

  const handleSessionExpired = useCallback(() => {
    cachedUser = null;
    setUser(null);
    setIsLoading(false);
    setSessionExpired(true);
    queryClient.clear();

    void fetch(`${API_BASE_URL}/api/auth/logout-traditional`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => undefined);
  }, []);

  useEffect(
    () => registerSessionExpiryHandler(handleSessionExpired),
    [handleSessionExpired],
  );

  const fetchUser = useCallback(async (forceRefresh = false) => {
    const startTime = Date.now();
    
    // Skip if already fetching or if we have cached data and not forcing refresh
    if (isFetching || (cachedUser && !forceRefresh)) {
      if (cachedUser) {
        console.log(`[UserContext] Cache hit - returning cached user in ${Date.now() - startTime}ms`);
        setUser(cachedUser);
        setIsLoading(false);
      }
      return;
    }

    console.log(`[UserContext] Cache miss - fetching user from server (forceRefresh=${forceRefresh})`);
    isFetching = true;
    
    // Set loading to true for forced refreshes (e.g., after login)
    // This ensures the root layout's useEffect re-triggers
    if (forceRefresh) {
      setIsLoading(true);
    }
    
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/user-session`, {
        credentials: 'include',
      });
      
      if (!response.ok) {
        if (response.status === 401) {
          if (cachedUser) {
            notifySessionExpired();
            setIsLoading(false);
            return;
          }
          cachedUser = null;
          setUser(null);
        } else if (!cachedUser) {
          setUser(null);
        }
        setIsLoading(false);
        return;
      }
      
      const data = await response.json();
      // API returns user data directly (not wrapped in a 'user' property)
      const newUser = (data.id ? data : null) as User | null;
      
      cachedUser = newUser;
      setUser(newUser);
      setSessionExpired(false);
      resetSessionExpiry();
      console.log(`[UserContext] User fetched from server in ${Date.now() - startTime}ms`);
    } catch (error) {
      console.error('[UserContext] Error fetching user:', error);
    } finally {
      setIsLoading(false);
      isFetching = false;
    }
  }, []);

  // Fetch user on mount only
  useEffect(() => {
    // Session lookup is asynchronous; state updates occur after its request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchUser();
  }, [fetchUser]);

  const logout = useCallback(async () => {
    try {
      await unregisterPushNotifications();
      await fetch(`${API_BASE_URL}/api/auth/logout-traditional`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch (error) {
      console.error('Logout error:', error);
    }
    
    // Clear all cached data to prevent stale data between user sessions
    cachedUser = null;
    setUser(null);
    setSessionExpired(false);
    resetSessionExpiry();
    queryClient.clear();
  }, []);

  const updateUserRoles = useCallback(async (userId: string, roles: ('coach' | 'parent')[]) => {
    const response = await fetch(`${API_BASE_URL}/api/auth/update-roles-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ userId, roles }),
    });
    
    if (!response.ok) {
      throw new Error('Failed to update roles');
    }
    
    // Update local cache immediately
    if (cachedUser) {
      cachedUser = { ...cachedUser, roles };
      setUser(cachedUser);
    }
    
    // Refresh from server in background
    setTimeout(() => fetchUser(true), 100);
  }, [fetchUser]);

  const setActiveClub = useCallback(async (clubId: string) => {
    const response = await fetch(`${API_BASE_URL}/api/auth/active-club`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ clubId }),
    });
    if (!response.ok) throw new Error('Could not switch clubs');
    await fetchUser(true);
    await queryClient.invalidateQueries();
  }, [fetchUser]);

  const refreshUser = useCallback(() => fetchUser(true), [fetchUser]);

  // Memoize context value to prevent unnecessary re-renders
  const contextValue = useMemo<UserContextType>(() => ({
    user,
    isAuthenticated: !!user,
    isLoading,
    sessionExpired,
    hasRole: (role: 'coach' | 'parent' | 'admin' | 'clubManager') => user?.roles?.includes(role) ?? false,
    isCoach: user?.roles?.includes('coach') ?? false,
    isParent: user?.roles?.includes('parent') ?? false,
    isAdmin: user?.roles?.includes('admin') ?? false,
    isClubManager: user?.roles?.includes('clubManager') ?? false,
    logout,
    updateUserRoles,
    setActiveClub,
    refreshUser,
  }), [user, isLoading, sessionExpired, logout, updateUserRoles, setActiveClub, refreshUser]);

  return (
    <UserContext.Provider value={contextValue}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
}

// Clear cache on logout (called from outside React)
export function clearUserCache() {
  cachedUser = null;
}
