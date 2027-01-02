import { Slot, useRouter, useSegments } from 'expo-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { UserProvider, useUser } from '@/context/UserContext';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { registerForPushNotifications } from '@/lib/pushNotifications';
import { actorFromRoles, destinationForNotification } from '@/lib/notificationNavigation';

function RootLayoutNav() {
  const { isAuthenticated, user, isLoading, sessionExpired } = useUser();
  const segments = useSegments();
  const router = useRouter();
  const askedForPush = useRef(false);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inTabsGroup = segments[0] === '(tabs)';
    const inTeamInvite = segments[0] === 'team-invite';
    const inAttendance = segments[0] === 'attendance';
    const inDependentDetail = segments[0] === 'dependents';
    const routeSegments = segments as readonly string[];
    const inClubManagerFlow = inAuthGroup && ['club-manager-apply', 'club-manager-status'].includes(routeSegments[1] || '');

    if (inTeamInvite) {
      return;
    } else if (!isAuthenticated && !inAuthGroup) {
      router.replace(sessionExpired ? '/(auth)/login' : '/(auth)/landing');
    } else if (isAuthenticated && !user?.roles?.length && inTabsGroup) {
      router.replace('/(auth)/role-selection');
    } else if (isAuthenticated && user?.roles?.length && !inTabsGroup && !inClubManagerFlow && !inAttendance && !inDependentDetail) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, user, segments, isLoading, sessionExpired, router]);

  useEffect(() => {
    if (!isAuthenticated || !user?.roles?.length || askedForPush.current) return;
    askedForPush.current = true;
    void registerForPushNotifications();
  }, [isAuthenticated, user?.roles?.length]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const openFromResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response || !user) return;
      const data = response.notification.request.content.data || {};
      const destination = destinationForNotification({
        messageId: typeof data.messageId === 'string' ? data.messageId : null,
        kind: typeof data.kind === 'string' ? data.kind : null,
        eventId: typeof data.eventId === 'string' ? data.eventId : null,
        actor: actorFromRoles(user.roles),
      });
      router.push({ pathname: destination.pathname as any, params: destination.params });
    };

    const subscription = Notifications.addNotificationResponseReceivedListener(openFromResponse);
    void Notifications.getLastNotificationResponseAsync().then(openFromResponse);
    return () => subscription.remove();
  }, [router, user]);

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#2563EB" />
      </View>
    );
  }

  return <Slot />;
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
});

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <UserProvider>
        <RootLayoutNav />
      </UserProvider>
    </QueryClientProvider>
  );
}
