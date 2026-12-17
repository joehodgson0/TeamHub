import { Slot, useRouter, useSegments } from 'expo-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { UserProvider, useUser } from '@/context/UserContext';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

function RootLayoutNav() {
  const { isAuthenticated, user, isLoading, sessionExpired } = useUser();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inTabsGroup = segments[0] === '(tabs)';
    const inTeamInvite = segments[0] === 'team-invite';
    const inClubManagerFlow = inAuthGroup && ['club-manager-apply', 'club-manager-status'].includes(String(segments[1] || ''));

    if (inTeamInvite) {
      return;
    } else if (!isAuthenticated && !inAuthGroup) {
      router.replace(sessionExpired ? '/(auth)/login' : '/(auth)/landing');
    } else if (isAuthenticated && !user?.roles?.length && inTabsGroup) {
      router.replace('/(auth)/role-selection');
    } else if (isAuthenticated && user?.roles?.length && !inTabsGroup && !inClubManagerFlow) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, user, segments, isLoading, sessionExpired]);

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
