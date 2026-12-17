import { Redirect } from 'expo-router';
import { useUser } from '@/context/UserContext';
import { View, ActivityIndicator } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/config';

export default function Index() {
  const { isAuthenticated, isLoading, user, sessionExpired } = useUser();
  const applications = useQuery({
    queryKey: ['/api/club-manager/applications/mine'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/club-manager/applications/mine`, { credentials: 'include' });
      if (!response.ok) return { applications: [] };
      return response.json();
    },
    enabled: isAuthenticated && !!user && !user.roles?.length,
    retry: false,
  });

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <Redirect href={sessionExpired ? '/(auth)/login' : '/(auth)/landing'} />;
  }

  if (!user?.roles?.length) {
    if (applications.isLoading) {
      return (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" />
        </View>
      );
    }
    if ((applications.data?.applications?.length ?? 0) > 0) {
      return <Redirect href="/(auth)/club-manager-status" />;
    }
    return <Redirect href="/(auth)/role-selection" />;
  }

  return <Redirect href="/(tabs)" />;
}
