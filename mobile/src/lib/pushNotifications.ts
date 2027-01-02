import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL } from '@/lib/config';

const DEVICE_ID_KEY = 'teamhub.push.deviceId';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId
    || Constants.easConfig?.projectId;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (existing) return existing;
  const created = `device_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  await SecureStore.setItemAsync(DEVICE_ID_KEY, created);
  return created;
}

export async function registerForPushNotifications(): Promise<{ granted: boolean; registered: boolean }> {
  if (Platform.OS === 'web') {
    return { granted: false, registered: false };
  }
  if (!Device.isDevice) {
    return { granted: false, registered: false };
  }

  const current = await Notifications.getPermissionsAsync();
  let status = current.status;
  if (status !== 'granted') {
    const requested = await Notifications.requestPermissionsAsync();
    status = requested.status;
  }
  if (status !== 'granted') {
    return { granted: false, registered: false };
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'TeamHub',
      importance: Notifications.AndroidImportance?.DEFAULT ?? 5,
    });
  }

  const id = projectId();
  if (!id) {
    return { granted: true, registered: false };
  }

  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId: id });
    const deviceId = await getOrCreateDeviceId();
    const response = await fetch(`${API_BASE_URL}/api/push/tokens`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'com.myapp.mobile',
      },
      body: JSON.stringify({
        deviceId,
        expoPushToken: token.data,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      }),
    });
    return { granted: true, registered: response.ok };
  } catch {
    return { granted: true, registered: false };
  }
}

export async function unregisterPushNotifications(): Promise<void> {
  try {
    const deviceId = await SecureStore.getItemAsync(DEVICE_ID_KEY);
    if (!deviceId) return;
    await fetch(`${API_BASE_URL}/api/push/tokens`, {
      method: 'DELETE',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'com.myapp.mobile',
      },
      body: JSON.stringify({ deviceId }),
    });
  } catch {
    // Logout should still succeed if the token cannot be removed.
  }
}
