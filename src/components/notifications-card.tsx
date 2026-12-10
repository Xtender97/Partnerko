import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { syncShoppingList } from '@/services/google-drive';
import {
  getAndroidExactTimingStatus,
  getNotificationStatus,
  openAppSystemSettings,
  reconcileTaskReminders,
  registerForPushNotificationsAsync,
  requestDisableBatteryOptimization,
  requestExactAlarmPermission,
  type AndroidExactTimingStatus,
  type NotificationPermissionState,
} from '@/services/notifications';
import { getDriveConnection, getOrCreateDeviceId, getTasks } from '@/storage/database';

/**
 * Displays push notification permission status and controls in Settings.
 */
export function NotificationsCard() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { language, text } = useAppPreferences();
  const [status, setStatus] = useState<NotificationPermissionState>('undetermined');
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [androidTiming, setAndroidTiming] = useState<AndroidExactTimingStatus>({
    exactAlarm: 'unsupported',
    canAskExactAlarm: false,
    batteryOptimization: 'unsupported',
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isRequestingExactAlarm, setIsRequestingExactAlarm] = useState(false);
  const [isRequestingBattery, setIsRequestingBattery] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const [next, timing] = await Promise.all([
        getNotificationStatus(),
        getAndroidExactTimingStatus(),
      ]);
      setStatus(next.status);
      setCanAskAgain(next.canAskAgain);
      setAndroidTiming(timing);

      if (next.status === 'granted') {
        void getTasks(db)
          .then((tasks) => reconcileTaskReminders(tasks, language))
          .catch(() => { });
      }
    } catch (error) {
      console.error('Failed to read notification status.', error);
    }
  }, [db, language]);

  useFocusEffect(
    useCallback(() => {
      void refreshStatus();
    }, [refreshStatus]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshStatus();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [refreshStatus]);

  const handleEnable = async () => {
    if (isLoading) {
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const result = await registerForPushNotificationsAsync({ requestPermission: true });
      setStatus(result.status);
      setCanAskAgain(result.canAskAgain);

      if (result.error) {
        setErrorMessage(result.error);
        return;
      }

      if (result.status === 'granted') {
        const tasks = await getTasks(db);
        await reconcileTaskReminders(tasks, language);
      }

      if (result.token) {
        const connection = await getDriveConnection(db);
        if (connection) {
          const deviceId = await getOrCreateDeviceId(db);
          await syncShoppingList(db, {
            localDevice: {
              deviceId,
              pushToken: result.token,
              language,
            },
          });
        }
      }
    } catch (error) {
      console.error('Failed to enable notifications.', error);
      setErrorMessage(error instanceof Error ? error.message : text.notificationsError);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestExactAlarm = async () => {
    if (isRequestingExactAlarm) {
      return;
    }

    setIsRequestingExactAlarm(true);
    setErrorMessage(null);
    try {
      const result = await requestExactAlarmPermission();
      await refreshStatus();
      if (result.status === 'granted') {
        const tasks = await getTasks(db);
        await reconcileTaskReminders(tasks, language);
      }
    } catch (error) {
      console.error('Failed to request exact alarm permission.', error);
      setErrorMessage(error instanceof Error ? error.message : text.notificationsError);
    } finally {
      setIsRequestingExactAlarm(false);
    }
  };

  const handleRequestBattery = async () => {
    if (isRequestingBattery) {
      return;
    }

    setIsRequestingBattery(true);
    setErrorMessage(null);
    try {
      await requestDisableBatteryOptimization();
      await refreshStatus();
    } catch (error) {
      console.error('Failed to request battery optimization exemption.', error);
      setErrorMessage(error instanceof Error ? error.message : text.notificationsError);
    } finally {
      setIsRequestingBattery(false);
    }
  };

  const handleOpenAppInfo = async () => {
    setErrorMessage(null);
    try {
      await openAppSystemSettings();
    } catch (error) {
      console.error('Failed to open app system settings.', error);
      setErrorMessage(error instanceof Error ? error.message : text.notificationsError);
    }
  };

  const statusText =
    status === 'granted'
      ? text.notificationsEnabled
      : status === 'unsupported'
        ? text.notificationsUnsupported
        : status === 'denied' && !canAskAgain
          ? text.notificationsDenied
          : text.notificationsDisabled;

  const statusColor =
    status === 'granted'
      ? theme.primary
      : status === 'denied' && !canAskAgain
        ? theme.error
        : theme.textSecondary;

  const showOpenSettings = status === 'denied' && !canAskAgain;
  const showActionButton = status !== 'granted' && status !== 'unsupported';
  const showAndroidExactTiming = Platform.OS === 'android' && status !== 'unsupported';

  const exactAlarmGranted = androidTiming.exactAlarm === 'granted';
  const batteryUnrestricted = androidTiming.batteryOptimization === 'unrestricted';
  const batteryRestricted = androidTiming.batteryOptimization === 'restricted';
  const batteryStatusText = batteryUnrestricted
    ? text.notificationsBatteryUnrestricted
    : batteryRestricted
      ? text.notificationsBatteryRestricted
      : text.notificationsBatteryUnknown;
  const batteryDotColor = batteryUnrestricted
    ? theme.primary
    : batteryRestricted
      ? theme.accent
      : theme.textSecondary;

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.cardTitle, { color: theme.text }]}>{text.notificationsTitle}</Text>
      <Text style={[styles.description, { color: theme.textSecondary }]}>
        {text.notificationsSubtitle}
      </Text>

      <View style={[styles.statusBox, { backgroundColor: theme.backgroundSelected }]}>
        <Text style={[styles.statusText, { color: statusColor }]}>{statusText}</Text>
      </View>

      <Text style={[styles.syncNote, { color: theme.textSecondary }]}>
        {text.notificationsTaskSyncNote}
      </Text>

      {errorMessage ? (
        <Text accessibilityRole="alert" style={[styles.errorMessage, { color: theme.error }]}>
          {text.notificationsError} {errorMessage}
        </Text>
      ) : null}

      {showActionButton ? (
        <Pressable
          accessibilityRole="button"
          disabled={isLoading}
          onPress={() =>
            showOpenSettings ? void Linking.openSettings() : void handleEnable()
          }
          style={({ pressed }) => [
            styles.actionButton,
            { backgroundColor: theme.primary, borderColor: theme.primary },
            isLoading && styles.disabled,
            pressed && styles.pressed,
          ]}>
          {isLoading ? (
            <ActivityIndicator color={theme.onPrimary} size="small" />
          ) : (
            <Text style={[styles.actionButtonText, { color: theme.onPrimary }]}>
              {showOpenSettings
                ? text.notificationsOpenSettingsButton
                : text.notificationsEnableButton}
            </Text>
          )}
        </Pressable>
      ) : null}

      {showAndroidExactTiming ? (
        <View style={[styles.exactSection, { borderTopColor: theme.border }]}>
          <Text style={[styles.exactTitle, { color: theme.text }]}>
            {text.notificationsExactSectionTitle}
          </Text>
          <Text style={[styles.exactSubtitle, { color: theme.textSecondary }]}>
            {text.notificationsExactSectionSubtitle}
          </Text>

          <View
            style={[
              styles.subCard,
              { backgroundColor: theme.background, borderColor: theme.border },
            ]}>
            <View style={styles.subCardHeader}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: exactAlarmGranted ? theme.primary : theme.accent },
                ]}
              />
              <Text style={[styles.subCardTitle, { color: theme.text }]}>
                {text.notificationsExactAlarmsTitle}
              </Text>
            </View>
            <Text
              style={[
                styles.subCardStatus,
                { color: exactAlarmGranted ? theme.primary : theme.accent },
              ]}>
              {exactAlarmGranted
                ? text.notificationsExactAlarmsGranted
                : text.notificationsExactAlarmsDenied}
            </Text>
            {!exactAlarmGranted ? (
              <>
                <Text style={[styles.subCardGuide, { color: theme.textSecondary }]}>
                  {text.notificationsExactAlarmsGuide}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={isRequestingExactAlarm}
                  onPress={() => void handleRequestExactAlarm()}
                  style={({ pressed }) => [
                    styles.actionButton,
                    styles.subCardButton,
                    { backgroundColor: theme.primary, borderColor: theme.primary },
                    isRequestingExactAlarm && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  {isRequestingExactAlarm ? (
                    <ActivityIndicator color={theme.onPrimary} size="small" />
                  ) : (
                    <Text style={[styles.actionButtonText, { color: theme.onPrimary }]}>
                      {text.notificationsExactAlarmsButton}
                    </Text>
                  )}
                </Pressable>
              </>
            ) : null}
          </View>

          <View
            style={[
              styles.subCard,
              { backgroundColor: theme.background, borderColor: theme.border },
            ]}>
            <View style={styles.subCardHeader}>
              <View style={[styles.statusDot, { backgroundColor: batteryDotColor }]} />
              <Text style={[styles.subCardTitle, { color: theme.text }]}>
                {text.notificationsBatteryTitle}
              </Text>
            </View>
            <Text style={[styles.subCardStatus, { color: batteryDotColor }]}>
              {batteryStatusText}
            </Text>
            {!batteryUnrestricted ? (
              <>
                <Text style={[styles.subCardGuide, { color: theme.textSecondary }]}>
                  {text.notificationsBatteryGuide}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={isRequestingBattery}
                  onPress={() => void handleRequestBattery()}
                  style={({ pressed }) => [
                    styles.actionButton,
                    styles.subCardButton,
                    { backgroundColor: theme.primary, borderColor: theme.primary },
                    isRequestingBattery && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  {isRequestingBattery ? (
                    <ActivityIndicator color={theme.onPrimary} size="small" />
                  ) : (
                    <Text style={[styles.actionButtonText, { color: theme.onPrimary }]}>
                      {text.notificationsBatteryButton}
                    </Text>
                  )}
                </Pressable>
              </>
            ) : null}
          </View>

          <Text style={[styles.oemHint, { color: theme.textMuted }]}>
            {text.notificationsBatteryOemHint}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleOpenAppInfo()}
            style={({ pressed }) => [
              styles.actionButton,
              styles.secondaryButton,
              { backgroundColor: theme.surface, borderColor: theme.border },
              pressed && styles.pressed,
            ]}>
            <Text style={[styles.actionButtonText, { color: theme.primary }]}>
              {text.notificationsOpenAppInfoButton}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 22, padding: 17, marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  description: { fontSize: 14, lineHeight: 20, marginTop: 5 },
  statusBox: { borderRadius: 15, padding: 12, marginTop: 15 },
  statusText: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
  syncNote: { fontSize: 12, lineHeight: 17, marginTop: 11 },
  errorMessage: { fontSize: 13, lineHeight: 19, marginTop: 12 },
  actionButton: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 14,
  },
  actionButtonText: { fontSize: 14, fontWeight: '700' },
  exactSection: {
    borderTopWidth: 1,
    marginTop: 16,
    paddingTop: 15,
    gap: 10,
  },
  exactTitle: { fontSize: 15, fontWeight: '700' },
  exactSubtitle: { fontSize: 13, lineHeight: 19 },
  subCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 13,
    gap: 6,
  },
  subCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusDot: { width: 9, height: 9, borderRadius: 5 },
  subCardTitle: { fontSize: 14, fontWeight: '700' },
  subCardStatus: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  subCardGuide: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  subCardButton: { marginTop: 8 },
  oemHint: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  secondaryButton: { marginTop: 2 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
