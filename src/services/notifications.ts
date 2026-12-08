import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type PermissionStatus,
} from 'expo-notifications';
import { Platform } from 'react-native';

import type { Language } from '@/constants/translations';
import type { SharedDeviceRegistration } from '@/services/google-drive';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const DEFAULT_CHANNEL_ID = 'default';

export type PartnerActivityEvent = {
  type: 'added' | 'bought';
  itemName: string;
};

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export interface NotificationStatusResult {
  status: NotificationPermissionState;
  canAskAgain: boolean;
}

export interface PushRegistrationResult extends NotificationStatusResult {
  token: string | null;
  error: string | null;
}

let handlerConfigured = false;

/**
 * Configures foreground notification presentation once for native platforms.
 */
export function configureNotificationHandler() {
  if (Platform.OS === 'web' || handlerConfigured) {
    return;
  }

  setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
  handlerConfigured = true;
}

async function ensureAndroidNotificationChannel() {
  if (Platform.OS !== 'android') {
    return;
  }

  await setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
    name: 'Partnerko',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#42674F',
  });
}

function mapPermissionStatus(status: PermissionStatus): NotificationPermissionState {
  if (status === 'granted') {
    return 'granted';
  }
  if (status === 'denied') {
    return 'denied';
  }
  return 'undetermined';
}

export async function getNotificationStatus(): Promise<NotificationStatusResult> {
  if (Platform.OS === 'web' || !Device.isDevice) {
    return { status: 'unsupported', canAskAgain: false };
  }

  const permission = await getPermissionsAsync();
  return {
    status: mapPermissionStatus(permission.status),
    canAskAgain: permission.canAskAgain,
  };
}

export async function registerForPushNotificationsAsync(options: {
  requestPermission: boolean;
}): Promise<PushRegistrationResult> {
  if (Platform.OS === 'web' || !Device.isDevice) {
    return { status: 'unsupported', canAskAgain: false, token: null, error: null };
  }

  await ensureAndroidNotificationChannel();

  let permission = await getPermissionsAsync();
  if (permission.status !== 'granted' && options.requestPermission) {
    permission = await requestPermissionsAsync();
  }

  const mappedStatus = mapPermissionStatus(permission.status);
  if (mappedStatus !== 'granted') {
    return {
      status: mappedStatus,
      canAskAgain: permission.canAskAgain,
      token: null,
      error: null,
    };
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

  try {
    const tokenResult = await getExpoPushTokenAsync(
      typeof projectId === 'string' && projectId ? { projectId } : undefined,
    );
    return {
      status: 'granted',
      canAskAgain: permission.canAskAgain,
      token: tokenResult.data,
      error: null,
    };
  } catch (error) {
    return {
      status: 'granted',
      canAskAgain: permission.canAskAgain,
      token: null,
      error: error instanceof Error ? error.message : 'Failed to fetch Expo push token.',
    };
  }
}

function formatActivityBody(names: string[]): string {
  const uniqueNames: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const trimmed = name.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    uniqueNames.push(trimmed);
  }

  if (uniqueNames.length === 0) {
    return '';
  }
  if (uniqueNames.length === 1) {
    return uniqueNames[0];
  }
  if (uniqueNames.length === 2) {
    return `${uniqueNames[0]}, ${uniqueNames[1]}`;
  }
  return `${uniqueNames[0]}, ${uniqueNames[1]} (+${uniqueNames.length - 2})`;
}

function getNotificationTitle(type: PartnerActivityEvent['type'], language: Language): string {
  if (type === 'added') {
    return language === 'sr' ? 'Nova stavka na listi' : 'New item on the list';
  }
  return language === 'sr' ? 'Kupljeno' : 'Marked as bought';
}

export async function notifyPartnerDevices(
  partnerDevices: SharedDeviceRegistration[],
  events: PartnerActivityEvent[],
): Promise<void> {
  if (!partnerDevices.length || !events.length) {
    return;
  }

  const groupedNames: Record<PartnerActivityEvent['type'], string[]> = {
    added: [],
    bought: [],
  };
  for (const event of events) {
    groupedNames[event.type].push(event.itemName);
  }

  const messages: {
    to: string;
    sound: 'default';
    channelId: string;
    title: string;
    body: string;
    data: { type: 'shopping_update'; action: PartnerActivityEvent['type'] };
  }[] = [];

  for (const action of ['added', 'bought'] as const) {
    const body = formatActivityBody(groupedNames[action]);
    if (!body) {
      continue;
    }

    for (const device of partnerDevices) {
      messages.push({
        to: device.pushToken,
        sound: 'default',
        channelId: DEFAULT_CHANNEL_ID,
        title: getNotificationTitle(action, device.language),
        body,
        data: { type: 'shopping_update', action },
      });
    }
  }

  if (!messages.length) {
    return;
  }

  try {
    const response = await fetch(EXPO_PUSH_ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });
    if (!response.ok) {
      const responseText = await response.text().catch(() => '');
      console.warn(
        `Expo Push request returned HTTP ${response.status}: ${responseText.slice(0, 200)}`,
      );
    }
  } catch (error) {
    console.warn('Failed to send partner push notification.', error);
  }
}
