import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { syncShoppingList } from '@/services/google-drive';
import {
  getNotificationStatus,
  reconcileTaskReminders,
  registerForPushNotificationsAsync,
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
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await getNotificationStatus();
      setStatus(next.status);
      setCanAskAgain(next.canAskAgain);
    } catch (error) {
      console.error('Failed to read notification status.', error);
    }
  }, []);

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
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
