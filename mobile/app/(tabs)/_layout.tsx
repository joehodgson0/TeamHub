import { Tabs } from 'expo-router';
import { memo, useCallback, useMemo } from 'react';
import { LayoutDashboard, Calendar, MessageSquare, Settings, PoundSterling, Baby } from 'lucide-react-native';
import type { ColorValue } from 'react-native';
import { useUser } from '@/context/UserContext';

type TabIconProps = { color: ColorValue; size: number };

function toIconColor(color: ColorValue): string {
  return typeof color === 'string' ? color : '#6B7280';
}

// Pre-create stable icon components to prevent re-renders
const DashboardIcon = memo(({ color, size }: { color: string; size: number }) => (
  <LayoutDashboard size={size} color={color} />
));
const EventsIcon = memo(({ color, size }: { color: string; size: number }) => (
  <Calendar size={size} color={color} />
));
const PostsIcon = memo(({ color, size }: { color: string; size: number }) => (
  <MessageSquare size={size} color={color} />
));
const FeesIcon = memo(({ color, size }: { color: string; size: number }) => (
  <PoundSterling size={size} color={color} />
));
const SettingsIcon = memo(({ color, size }: { color: string; size: number }) => (
  <Settings size={size} color={color} />
));
const DependentsIcon = memo(({ color, size }: { color: string; size: number }) => (
  <Baby size={size} color={color} />
));

function TabsLayout() {
  const { user } = useUser();
  const isParent = Boolean(user?.roles?.includes('parent'));
  // Memoize screen options to prevent recalculation
  const screenOptions = useMemo(() => ({
    headerShown: true,
    tabBarActiveTintColor: '#2563EB',
    tabBarInactiveTintColor: '#6B7280',
  }), []);

  // Stable icon callbacks
  const renderDashboardIcon = useCallback(({ color, size }: TabIconProps) => (
    <DashboardIcon color={toIconColor(color)} size={size} />
  ), []);
  const renderEventsIcon = useCallback(({ color, size }: TabIconProps) => (
    <EventsIcon color={toIconColor(color)} size={size} />
  ), []);
  const renderPostsIcon = useCallback(({ color, size }: TabIconProps) => (
    <PostsIcon color={toIconColor(color)} size={size} />
  ), []);
  const renderFeesIcon = useCallback(({ color, size }: TabIconProps) => (
    <FeesIcon color={toIconColor(color)} size={size} />
  ), []);
  const renderSettingsIcon = useCallback(({ color, size }: TabIconProps) => (
    <SettingsIcon color={toIconColor(color)} size={size} />
  ), []);
  const renderDependentsIcon = useCallback(({ color, size }: TabIconProps) => (
    <DependentsIcon color={toIconColor(color)} size={size} />
  ), []);

  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarLabel: 'Dashboard',
          tabBarIcon: renderDashboardIcon,
          lazy: false,
        }}
      />
      <Tabs.Screen
        name="teams"
        options={{
          title: 'Team',
          href: null,
          lazy: true,
        }}
      />
      <Tabs.Screen
        name="dependents"
        options={{
          title: 'Dependents',
          tabBarLabel: 'Dependents',
          tabBarIcon: renderDependentsIcon,
          href: isParent ? undefined : null,
          lazy: true,
        }}
      />
      <Tabs.Screen
        name="events"
        options={{
          title: 'Events',
          tabBarLabel: 'Events',
          tabBarIcon: renderEventsIcon,
          lazy: false,
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: 'Messages',
          tabBarLabel: 'Messages',
          tabBarIcon: renderPostsIcon,
          lazy: false,
        }}
      />
      <Tabs.Screen
        name="posts"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="fees"
        options={{
          title: 'Fees',
          tabBarLabel: 'Fees',
          tabBarIcon: renderFeesIcon,
          lazy: true,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarLabel: 'Settings',
          tabBarIcon: renderSettingsIcon,
          lazy: false,
        }}
      />
    </Tabs>
  );
}

// Memoize to prevent unnecessary re-renders on tab navigation
export default memo(TabsLayout);
