import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Modal } from 'react-native';
import { useQuery, useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useUser } from '@/context/UserContext';
import { API_BASE_URL } from '@/lib/config';
import { refreshAllVisibleData } from '@/lib/queryKeys';
import { actorFromRoles, destinationForNotification } from '@/lib/notificationNavigation';
import { useMemo, useState, memo } from 'react';

type InboxItem = {
  id: string;
  kind: string;
  title: string;
  unread: boolean;
  senderName: string;
  sentAt: string | null;
  body?: string;
};

function kindLabel(kind: string) {
  if (kind === 'urgent') return 'Urgent alert';
  if (kind === 'reminder') return 'Reminder';
  if (kind === 'attendance_request') return 'Attendance request';
  if (kind === 'team_update') return 'Team update';
  if (kind === 'match_report') return 'Match report';
  if (kind === 'kit_notice') return 'Kit notice';
  if (kind === 'event_notice') return 'Event notice';
  return 'General';
}

function MessagesScreen() {
  const { user } = useUser();
  const [refreshing, setRefreshing] = useState(false);
  const params = useLocalSearchParams<{ messageId?: string }>();
  const [openedId, setOpenedId] = useState<string | null>(null);
  const selectedId = openedId || (typeof params.messageId === 'string' ? params.messageId : null);
  const isParentOnly = Boolean(user?.roles?.includes('parent') && !user?.roles?.some((role: string) => role !== 'parent'));

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshAllVisibleData();
    setRefreshing(false);
  };

  const { data: inboxResponse, isLoading } = useQuery({
    queryKey: ['/api/messages/inbox'],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/messages/inbox`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: !!user,
  });

  const { data: detailResponse } = useQuery({
    queryKey: ['/api/messages', selectedId],
    queryFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/messages/${selectedId}`, {
        credentials: 'include',
      });
      return response.json();
    },
    enabled: !!selectedId,
  });

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`${API_BASE_URL}/api/messages/${id}/read`, {
        method: 'POST',
        credentials: 'include',
      });
    },
  });

  const messages: InboxItem[] = useMemo(() => inboxResponse?.messages || [], [inboxResponse?.messages]);
  const selected = detailResponse?.message;

  async function openMessage(item: InboxItem) {
    setOpenedId(item.id);
    if (item.unread) {
      await markRead.mutateAsync(item.id);
    }
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <View style={styles.content}>
        <Text style={styles.title}>Messages</Text>
        <Text style={styles.subtitle}>
          {isParentOnly
            ? 'Club notices, team updates and match reports for your family.'
            : 'Club and team messages for your teams and club.'}
        </Text>
        {isLoading ? (
          <Text style={styles.loadingText}>Loading messages...</Text>
        ) : messages.length > 0 ? (
          <View style={styles.list}>
            {messages.map((item) => (
              <TouchableOpacity key={item.id} style={styles.card} onPress={() => openMessage(item)}>
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, item.unread && styles.unreadTitle]}>{item.title}</Text>
                  {item.unread && <Text style={styles.unreadBadge}>Unread</Text>}
                </View>
                {item.body ? <Text style={styles.cardBody} numberOfLines={2}>{item.body}</Text> : null}
                <Text style={styles.meta}>{kindLabel(item.kind)} · {item.senderName}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No messages yet</Text>
            <Text style={styles.emptySubtext}>Club notices and team updates will appear here</Text>
          </View>
        )}
      </View>

      <Modal visible={!!selectedId} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpenedId(null)}>
        <View style={styles.detailContainer}>
          <TouchableOpacity onPress={() => setOpenedId(null)}>
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
          {selected ? (
            <>
              <Text style={styles.detailTitle}>{selected.title}</Text>
              <Text style={styles.meta}>{kindLabel(selected.kind)} · From {selected.senderName}</Text>
              <Text style={styles.detailBody}>{selected.body}</Text>
              {selected.kind === 'attendance_request' && selected.event?.id ? (
                <TouchableOpacity
                  style={styles.cta}
                  onPress={() => {
                    const destination = destinationForNotification({
                      messageId: selected.id,
                      kind: selected.kind,
                      eventId: selected.event.id,
                      actor: actorFromRoles(user?.roles),
                    });
                    setOpenedId(null);
                    router.push({ pathname: destination.pathname as any, params: destination.params });
                  }}
                  testID="button-open-attendance-request"
                >
                  <Text style={styles.ctaText}>
                    {user?.roles?.includes('coach') ? 'Open attendance' : 'Respond for your child'}
                  </Text>
                </TouchableOpacity>
              ) : selected.event?.id ? (
                <TouchableOpacity
                  style={styles.cta}
                  onPress={() => {
                    setOpenedId(null);
                    router.push({ pathname: '/(tabs)/events', params: { eventId: selected.event.id } });
                  }}
                >
                  <Text style={styles.ctaText}>Open event</Text>
                </TouchableOpacity>
              ) : null}
            </>
          ) : (
            <Text style={styles.loadingText}>Loading message...</Text>
          )}
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20 },
  title: { fontSize: 24, fontWeight: 'bold', marginBottom: 8 },
  subtitle: { fontSize: 14, color: '#666', marginBottom: 20 },
  loadingText: { textAlign: 'center', color: '#666', marginTop: 20 },
  list: { gap: 12 },
  card: {
    padding: 16,
    backgroundColor: '#f9f9f9',
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#007AFF',
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: '#111', flex: 1 },
  unreadTitle: { fontWeight: '700' },
  unreadBadge: { color: '#007AFF', fontSize: 12, fontWeight: '600' },
  cardBody: { fontSize: 14, color: '#333', marginBottom: 8 },
  meta: { fontSize: 12, color: '#666' },
  emptyContainer: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 16, color: '#666', marginBottom: 8 },
  emptySubtext: { fontSize: 14, color: '#999', textAlign: 'center' },
  detailContainer: { flex: 1, padding: 20, backgroundColor: '#fff' },
  closeText: { color: '#007AFF', fontSize: 16, marginBottom: 16 },
  detailTitle: { fontSize: 22, fontWeight: '700', marginBottom: 8 },
  detailBody: { fontSize: 16, lineHeight: 24, marginTop: 16, color: '#111' },
  cta: {
    marginTop: 20,
    backgroundColor: '#007AFF',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});

export default memo(MessagesScreen);
