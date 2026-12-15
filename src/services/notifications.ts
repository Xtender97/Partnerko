import * as Battery from 'expo-battery';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as IntentLauncher from 'expo-intent-launcher';
import {
  AndroidImportance,
  SchedulableTriggerInputTypes,
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  getExactAlarmPermissionsAsync,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestExactAlarmPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type PermissionStatus,
} from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import type { Language } from '@/constants/translations';
import type { SharedDeviceRegistration } from '@/services/google-drive';
import type { TaskItem } from '@/storage/database';
import {
  buildTaskReminderPlan,
  MAX_SCHEDULED_TASK_NOTIFICATIONS_ANDROID,
  MAX_SCHEDULED_TASK_NOTIFICATIONS_IOS,
  TASK_REMINDER_PREFIX,
  type PlannedTaskReminder,
} from '@/utils/task-reminders';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const DEFAULT_CHANNEL_ID = 'default';
const ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS =
  'android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS';
const ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS =
  'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS';
const ACTION_REQUEST_SCHEDULE_EXACT_ALARM = 'android.settings.REQUEST_SCHEDULE_EXACT_ALARM';

function getAndroidPackageName(): string {
  return Constants.expoConfig?.android?.package ?? 'com.partnerko.app';
}

export type PartnerActivityEvent =
  | {
      type: 'added' | 'bought';
      itemName: string;
      listId?: string | null;
      listName?: string | null;
    }
  | {
      type: 'task_added' | 'task_completed';
      taskTitle: string;
    };

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';
export type ExactAlarmPermissionState = 'granted' | 'denied' | 'unsupported';
export type BatteryOptimizationState = 'unrestricted' | 'restricted' | 'unknown' | 'unsupported';

export interface NotificationStatusResult {
  status: NotificationPermissionState;
  canAskAgain: boolean;
}

export interface AndroidExactTimingStatus {
  exactAlarm: ExactAlarmPermissionState;
  canAskExactAlarm: boolean;
  batteryOptimization: BatteryOptimizationState;
}

export interface PushRegistrationResult extends NotificationStatusResult {
  token: string | null;
  error: string | null;
}

let handlerConfigured = false;
let androidChannelConfigured = false;
let cachedPushRegistration: PushRegistrationResult | null = null;
let lastTokenErrorAt: number | null = null;
const PUSH_TOKEN_ERROR_RETRY_MS = 60_000;

export function invalidatePushRegistrationCache(): void {
  cachedPushRegistration = null;
  lastTokenErrorAt = null;
}

export function invalidatePushRegistrationCacheIfUnready(): void {
  if (cachedPushRegistration?.status === 'granted' && cachedPushRegistration.token !== null) {
    return;
  }
  invalidatePushRegistrationCache();
}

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
  if (Platform.OS !== 'android' || androidChannelConfigured) {
    return;
  }

  await setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
    name: 'Partnerko',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#42674F',
  });
  androidChannelConfigured = true;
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

/**
 * Checks whether Android currently allows exact alarms (`SCHEDULE_EXACT_ALARM`).
 */
export async function getExactAlarmStatus(): Promise<{
  status: ExactAlarmPermissionState;
  canAskAgain: boolean;
}> {
  if (Platform.OS !== 'android' || !Device.isDevice) {
    return { status: 'unsupported', canAskAgain: false };
  }

  try {
    const response = await getExactAlarmPermissionsAsync();
    return {
      status: response.granted ? 'granted' : 'denied',
      canAskAgain: response.canAskAgain,
    };
  } catch {
    return { status: 'denied', canAskAgain: false };
  }
}

/**
 * Opens the Android "Alarms & reminders" screen for Partnerko and returns updated status.
 */
export async function requestExactAlarmPermission(): Promise<{
  status: ExactAlarmPermissionState;
  canAskAgain: boolean;
}> {
  if (Platform.OS !== 'android' || !Device.isDevice) {
    return { status: 'unsupported', canAskAgain: false };
  }

  try {
    const response = await requestExactAlarmPermissionsAsync();
    return {
      status: response.granted ? 'granted' : 'denied',
      canAskAgain: response.canAskAgain,
    };
  } catch {
    try {
      await IntentLauncher.startActivityAsync(ACTION_REQUEST_SCHEDULE_EXACT_ALARM, {
        data: `package:${getAndroidPackageName()}`,
      });
    } catch {
      await Linking.openSettings();
    }
    return await getExactAlarmStatus();
  }
}

/**
 * Checks whether Android battery optimization is currently restricting Partnerko.
 * `isBatteryOptimizationEnabledAsync()` returns `true` when Android restricts background work.
 */
export async function getBatteryOptimizationStatus(): Promise<BatteryOptimizationState> {
  if (Platform.OS !== 'android' || !Device.isDevice) {
    return 'unsupported';
  }

  try {
    const isOptimized = await Battery.isBatteryOptimizationEnabledAsync();
    return isOptimized ? 'restricted' : 'unrestricted';
  } catch {
    return 'unknown';
  }
}

/**
 * Launches the Android system prompt or battery settings to exempt Partnerko from battery optimization.
 */
export async function requestDisableBatteryOptimization(): Promise<BatteryOptimizationState> {
  if (Platform.OS !== 'android' || !Device.isDevice) {
    return 'unsupported';
  }

  const current = await getBatteryOptimizationStatus();
  if (current === 'unrestricted') {
    return 'unrestricted';
  }

  try {
    await IntentLauncher.startActivityAsync(ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, {
      data: `package:${getAndroidPackageName()}`,
    });
  } catch {
    try {
      await IntentLauncher.startActivityAsync(ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
    } catch {
      await Linking.openSettings();
    }
  }

  return await getBatteryOptimizationStatus();
}

/**
 * Opens Partnerko's system App Info settings page.
 */
export async function openAppSystemSettings(): Promise<void> {
  await Linking.openSettings();
}

/**
 * Reads both Android exact-alarm permission and battery-optimization exemption status.
 */
export async function getAndroidExactTimingStatus(): Promise<AndroidExactTimingStatus> {
  const [exact, batteryOptimization] = await Promise.all([
    getExactAlarmStatus(),
    getBatteryOptimizationStatus(),
  ]);
  return {
    exactAlarm: exact.status,
    canAskExactAlarm: exact.canAskAgain,
    batteryOptimization,
  };
}

export async function registerForPushNotificationsAsync(options: {
  requestPermission: boolean;
  forceRefresh?: boolean;
}): Promise<PushRegistrationResult> {
  if (Platform.OS === 'web' || !Device.isDevice) {
    return { status: 'unsupported', canAskAgain: false, token: null, error: null };
  }

  if (!options.forceRefresh && cachedPushRegistration) {
    const hasValidToken =
      cachedPushRegistration.status === 'granted' && cachedPushRegistration.token !== null;
    const withinErrorCooldown =
      cachedPushRegistration.status === 'granted' &&
      cachedPushRegistration.token === null &&
      lastTokenErrorAt !== null &&
      Date.now() - lastTokenErrorAt < PUSH_TOKEN_ERROR_RETRY_MS;
    const passiveDeniedOrUndetermined =
      !options.requestPermission && cachedPushRegistration.status !== 'granted';

    if (hasValidToken || withinErrorCooldown || passiveDeniedOrUndetermined) {
      return cachedPushRegistration;
    }
  }

  await ensureAndroidNotificationChannel();

  let permission = await getPermissionsAsync();
  if (permission.status !== 'granted' && options.requestPermission) {
    permission = await requestPermissionsAsync();
  }

  const mappedStatus = mapPermissionStatus(permission.status);
  if (mappedStatus !== 'granted') {
    const result: PushRegistrationResult = {
      status: mappedStatus,
      canAskAgain: permission.canAskAgain,
      token: null,
      error: null,
    };
    cachedPushRegistration = result;
    lastTokenErrorAt = null;
    return result;
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

  try {
    const tokenResult = await getExpoPushTokenAsync(
      typeof projectId === 'string' && projectId ? { projectId } : undefined,
    );
    const result: PushRegistrationResult = {
      status: 'granted',
      canAskAgain: permission.canAskAgain,
      token: tokenResult.data,
      error: null,
    };
    cachedPushRegistration = result;
    lastTokenErrorAt = null;
    return result;
  } catch (error) {
    const result: PushRegistrationResult = {
      status: 'granted',
      canAskAgain: permission.canAskAgain,
      token: null,
      error: error instanceof Error ? error.message : 'Failed to fetch Expo push token.',
    };
    cachedPushRegistration = result;
    lastTokenErrorAt = Date.now();
    return result;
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

function getNotificationTitle(
  type: PartnerActivityEvent['type'],
  language: Language,
): string {
  switch (type) {
    case 'added':
      return language === 'sr' ? 'Nova stavka na listi' : 'New item on the list';
    case 'bought':
      return language === 'sr' ? 'Kupljeno' : 'Marked as bought';
    case 'task_added':
      return language === 'sr' ? 'Novi zajednički zadatak' : 'New shared task';
    case 'task_completed':
      return language === 'sr' ? 'Zadatak je obavljen' : 'Task completed';
  }
}

function getPushCategoryType(
  type: PartnerActivityEvent['type'],
): 'shopping_update' | 'task_update' {
  return type === 'task_added' || type === 'task_completed'
    ? 'task_update'
    : 'shopping_update';
}

export interface ReconcileTaskRemindersResult {
  scheduledCount: number;
  permissionGranted: boolean;
  exactAlarmGranted: boolean;
}

let reconcileQueue: Promise<unknown> = Promise.resolve();

function getTaskReminderNotificationTitle(
  kind: PlannedTaskReminder['kind'],
  language: Language,
): string {
  if (kind === 'primary') {
    return language === 'sr' ? 'Podsetnik za zadatak' : 'Task reminder';
  }
  return language === 'sr' ? 'Zadatak kasni' : 'Overdue task';
}

export function reconcileTaskReminders(
  tasks: TaskItem[],
  language: Language,
): Promise<ReconcileTaskRemindersResult> {
  const run = reconcileQueue.then(() => reconcileTaskRemindersInternal(tasks, language));
  reconcileQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function reconcileTaskRemindersInternal(
  tasks: TaskItem[],
  language: Language,
): Promise<ReconcileTaskRemindersResult> {
  if (Platform.OS === 'web') {
    return { scheduledCount: 0, permissionGranted: false, exactAlarmGranted: false };
  }

  try {
    const permission = await getPermissionsAsync();
    if (permission.status !== 'granted') {
      return { scheduledCount: 0, permissionGranted: false, exactAlarmGranted: false };
    }

    await ensureAndroidNotificationChannel();

    const exactAlarm = await getExactAlarmStatus();
    const exactAlarmGranted = Platform.OS !== 'android' || exactAlarm.status === 'granted';

    const maxScheduled =
      Platform.OS === 'ios'
        ? MAX_SCHEDULED_TASK_NOTIFICATIONS_IOS
        : MAX_SCHEDULED_TASK_NOTIFICATIONS_ANDROID;
    const plan = buildTaskReminderPlan(tasks, { maxScheduled });
    const desiredById = new Map<string, PlannedTaskReminder>(
      plan.map((item) => [item.identifier, item]),
    );

    const scheduled = await getAllScheduledNotificationsAsync();
    const keptIdentifiers = new Set<string>();

    for (const request of scheduled) {
      if (!request.identifier.startsWith(TASK_REMINDER_PREFIX)) {
        continue;
      }
      const desired = desiredById.get(request.identifier);
      const data = request.content.data;
      const isMatching =
        desired !== undefined &&
        typeof data === 'object' &&
        data !== null &&
        data.reminderKind === desired.kind &&
        data.scheduleKey === desired.scheduleKey &&
        data.title === desired.taskTitle &&
        data.language === language &&
        data.delivery === 'alarmClock' &&
        data.exactAlarm === exactAlarmGranted;

      if (isMatching) {
        keptIdentifiers.add(request.identifier);
      } else {
        await cancelScheduledNotificationAsync(request.identifier);
      }
    }

    for (const [identifier, item] of desiredById.entries()) {
      if (keptIdentifiers.has(identifier)) {
        continue;
      }
      const trigger =
        item.trigger.type === 'daily'
          ? {
              type: SchedulableTriggerInputTypes.DAILY,
              hour: item.trigger.hour,
              minute: item.trigger.minute,
              channelId: DEFAULT_CHANNEL_ID,
              delivery: 'alarmClock' as const,
            }
          : {
              type: SchedulableTriggerInputTypes.DATE,
              date: new Date(Date.parse(item.trigger.timestampIso)),
              channelId: DEFAULT_CHANNEL_ID,
              delivery: 'alarmClock' as const,
            };

      await scheduleNotificationAsync({
        identifier,
        content: {
          title: getTaskReminderNotificationTitle(item.kind, language),
          body: item.taskTitle,
          sound: 'default',
          data: {
            type: 'task_reminder',
            taskId: item.taskId,
            reminderKind: item.kind,
            scheduleKey: item.scheduleKey,
            title: item.taskTitle,
            language,
            delivery: 'alarmClock',
            exactAlarm: exactAlarmGranted,
          },
        },
        trigger,
      });
    }

    return {
      scheduledCount: desiredById.size,
      permissionGranted: true,
      exactAlarmGranted,
    };
  } catch (error) {
    console.warn('Failed to reconcile local task reminders.', error);
    return { scheduledCount: 0, permissionGranted: false, exactAlarmGranted: false };
  }
}

export async function notifyPartnerDevices(
  partnerDevices: SharedDeviceRegistration[],
  events: PartnerActivityEvent[],
): Promise<void> {
  if (!partnerDevices.length || !events.length) {
    return;
  }

  interface GroupedEventEntry {
    label: string;
    listId: string | null;
    listName: string | null;
  }

  const groupedEntries: Record<PartnerActivityEvent['type'], GroupedEventEntry[]> = {
    added: [],
    bought: [],
    task_added: [],
    task_completed: [],
  };
  for (const event of events) {
    switch (event.type) {
      case 'added':
      case 'bought': {
        const trimmedListName = event.listName?.trim() || null;
        const trimmedListId = event.listId?.trim() || null;
        groupedEntries[event.type].push({
          label: event.itemName,
          listId: trimmedListId,
          listName: trimmedListName,
        });
        break;
      }
      case 'task_added':
      case 'task_completed':
        groupedEntries[event.type].push({
          label: event.taskTitle,
          listId: null,
          listName: null,
        });
        break;
    }
  }

  const messages: {
    to: string;
    sound: 'default';
    priority: 'high';
    channelId: string;
    title: string;
    body: string;
    data: {
      type: 'shopping_update' | 'task_update';
      action: PartnerActivityEvent['type'];
      listId?: string;
    };
  }[] = [];

  for (const action of ['added', 'bought', 'task_added', 'task_completed'] as const) {
    const entries = groupedEntries[action];
    if (!entries.length) {
      continue;
    }

    const listNames = new Set(entries.map((entry) => entry.listName).filter(Boolean));
    const hasUniformListName =
      listNames.size === 1 && entries.every((entry) => entry.listName !== null);
    const uniformListName = hasUniformListName ? [...listNames][0]! : null;

    const listIds = new Set(entries.map((entry) => entry.listId).filter(Boolean));
    const uniformListId = listIds.size === 1 ? [...listIds][0]! : undefined;

    const formattedLabels = entries.map((entry) => {
      if (uniformListName || !entry.listName) {
        return entry.label;
      }
      const trimmed = entry.label.trim();
      return trimmed ? `${trimmed} (${entry.listName})` : entry.label;
    });

    const body = formatActivityBody(formattedLabels);
    if (!body) {
      continue;
    }

    const categoryType = getPushCategoryType(action);
    for (const device of partnerDevices) {
      const baseTitle = getNotificationTitle(action, device.language);
      const title = uniformListName ? `${baseTitle} · ${uniformListName}` : baseTitle;
      messages.push({
        to: device.pushToken,
        sound: 'default',
        priority: 'high',
        channelId: DEFAULT_CHANNEL_ID,
        title,
        body,
        data: {
          type: categoryType,
          action,
          ...(uniformListId ? { listId: uniformListId } : {}),
        },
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
