import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, Platform } from 'react-native';

import type { Language } from '@/constants/translations';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { syncShoppingList } from '@/services/google-drive';
import {
  invalidatePushRegistrationCacheIfUnready,
  notifyPartnerDevices,
  reconcileTaskReminders,
  registerForPushNotificationsAsync,
  type PartnerActivityEvent,
} from '@/services/notifications';
import {
  SyncCoordinator,
  type SyncCoordinatorState,
  type SyncStatus,
} from '@/services/sync-coordinator';
import {
  getDriveConnection,
  getOrCreateDeviceId,
  getTasks,
  hasPendingLocalChanges,
  saveSelectedShoppingListId,
} from '@/storage/database';
import type { SQLiteDatabase } from 'expo-sqlite';

interface SyncContextValue {
  syncStatus: SyncStatus;
  syncError: string | null;
  syncVersion: number;
  triggerFocusSync: (options?: { requestNotificationPermission?: boolean }) => Promise<void>;
  triggerEditSync: () => Promise<void>;
  triggerManualSync: () => Promise<void>;
  enqueueNotifyEvents: (events: PartnerActivityEvent[]) => void;
  notifyConnectionChanged: (connected: boolean) => void;
}

const SyncContext = createContext<SyncContextValue | null>(null);

function createSyncCoordinatorInstance(initialDb: SQLiteDatabase, initialLanguage: Language) {
  let currentDb = initialDb;
  let currentLanguage = initialLanguage;

  const coordinator = new SyncCoordinator({
    hasDriveConnection: async () => Boolean(await getDriveConnection(currentDb)),
    hasPendingChanges: () => hasPendingLocalChanges(currentDb),
    getLocalDevice: async (requestPermission) => {
      const deviceId = await getOrCreateDeviceId(currentDb);
      const registration = await registerForPushNotificationsAsync({
        requestPermission,
      }).catch(() => null);
      return {
        deviceId,
        pushToken: registration?.token ?? null,
        language: currentLanguage,
      };
    },
    runSync: (localDevice) => syncShoppingList(currentDb, { localDevice }),
    notifyPartner: (devices, events) => notifyPartnerDevices(devices, events),
  });

  return {
    coordinator,
    updateContext(nextDb: SQLiteDatabase, nextLanguage: Language) {
      currentDb = nextDb;
      currentLanguage = nextLanguage;
    },
  };
}

export function SyncProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { language } = useAppPreferences();
  const hasAutoRequestedNotifications = useRef(false);

  const [{ coordinator, updateContext }] = useState(() =>
    createSyncCoordinatorInstance(db, language),
  );

  const [state, setState] = useState<SyncCoordinatorState>(() => coordinator.getState());

  useEffect(() => {
    updateContext(db, language);
  }, [db, language, updateContext]);

  useEffect(() => {
    const unsubscribe = coordinator.subscribe(setState);
    return () => {
      unsubscribe();
      coordinator.dispose();
    };
  }, [coordinator]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const triggerSyncOnPush = () => {
      void getDriveConnection(db)
        .then((connection) => {
          if (connection) {
            void coordinator.requestSync('push');
          }
        })
        .catch(() => {});
    };

    const reconcileLocalTaskReminders = () => {
      void getTasks(db)
        .then((tasks) => reconcileTaskReminders(tasks, language))
        .catch(() => {});
    };

    reconcileLocalTaskReminders();

    const handleNotificationResponse = (response: Notifications.NotificationResponse) => {
      triggerSyncOnPush();
      const data = response.notification.request.content.data;
      if (typeof data === 'object' && data !== null) {
        if (data.type === 'task_reminder' || data.type === 'task_update') {
          router.push('/tasks');
        } else if (data.type === 'shopping_update') {
          if (typeof data.listId === 'string' && data.listId.trim()) {
            void saveSelectedShoppingListId(db, data.listId).catch(() => {});
          }
          router.push('/');
        }
      }
    };

    const receivedSub = Notifications.addNotificationReceivedListener(() => {
      triggerSyncOnPush();
      reconcileLocalTaskReminders();
    });
    const responseSub = Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse,
    );
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void coordinator.flushPendingSync();
      } else if (nextState === 'active') {
        invalidatePushRegistrationCacheIfUnready();
        reconcileLocalTaskReminders();
      }
    });

    return () => {
      receivedSub.remove();
      responseSub.remove();
      appStateSub.remove();
    };
  }, [coordinator, db, language]);

  const triggerFocusSync = useCallback(
    (options?: { requestNotificationPermission?: boolean }) => {
      let requestNotificationPermission = false;
      if (options?.requestNotificationPermission && !hasAutoRequestedNotifications.current) {
        hasAutoRequestedNotifications.current = true;
        requestNotificationPermission = true;
      }
      return coordinator.requestSync('focus', { requestNotificationPermission });
    },
    [coordinator],
  );

  const triggerEditSync = useCallback(() => coordinator.requestSync('edit'), [coordinator]);
  const triggerManualSync = useCallback(() => coordinator.requestSync('manual'), [coordinator]);
  const enqueueNotifyEvents = useCallback(
    (events: PartnerActivityEvent[]) => coordinator.enqueueNotifyEvents(events),
    [coordinator],
  );
  const notifyConnectionChanged = useCallback(
    (connected: boolean) => coordinator.handleConnectionChanged(connected),
    [coordinator],
  );

  const value = useMemo<SyncContextValue>(
    () => ({
      syncStatus: state.status,
      syncError: state.error,
      syncVersion: state.syncVersion,
      triggerFocusSync,
      triggerEditSync,
      triggerManualSync,
      enqueueNotifyEvents,
      notifyConnectionChanged,
    }),
    [
      enqueueNotifyEvents,
      notifyConnectionChanged,
      state.error,
      state.status,
      state.syncVersion,
      triggerEditSync,
      triggerFocusSync,
      triggerManualSync,
    ],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const context = useContext(SyncContext);
  if (!context) {
    throw new Error('useSync must be used within SyncProvider.');
  }
  return context;
}
