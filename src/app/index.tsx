import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import type { Language, Translation } from '@/constants/translations';
import { formatCreatedMeta } from '@/utils/author';
import {
  addShoppingItem,
  getDriveConnection,
  getOrCreateDeviceId,
  getShoppingItems,
  removeShoppingItem,
  setShoppingItemBought,
  type ShoppingItem,
} from '@/storage/database';
import { syncShoppingList } from '@/services/google-drive';
import {
  notifyPartnerDevices,
  registerForPushNotificationsAsync,
  type PartnerActivityEvent,
} from '@/services/notifications';
import { getVisibleBoughtSections } from '@/utils/shopping-list';

type SyncStatus = 'checking' | 'disconnected' | 'syncing' | 'synced' | 'error';

export default function ShoppingListScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { language, text } = useAppPreferences();
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [itemName, setItemName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('checking');
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncInProgress = useRef(false);
  const syncRequested = useRef(false);
  const pendingNotifyEvents = useRef<PartnerActivityEvent[]>([]);
  const hasAutoRequestedNotifications = useRef(false);

  const refreshItems = useCallback(async () => {
    try {
      setItems(await getShoppingItems(db));
      setErrorMessage(null);
    } catch (error) {
      console.error('Failed to load shopping items.', error);
      setErrorMessage(text.loadError);
    } finally {
      setIsLoading(false);
    }
  }, [db, text.loadError]);

  useEffect(() => {
    let active = true;

    getShoppingItems(db)
      .then((loadedItems) => {
        if (active) {
          setItems(loadedItems);
          setErrorMessage(null);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to load shopping items.', error);
        if (active) {
          setErrorMessage(text.loadError);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [db, text.loadError]);

  const syncList = useCallback(async () => {
    if (syncInProgress.current) {
      syncRequested.current = true;
      return;
    }

    syncInProgress.current = true;
    try {
      do {
        syncRequested.current = false;
        setSyncStatus('syncing');
        setSyncError(null);
        try {
          const deviceId = await getOrCreateDeviceId(db);
          const shouldRequestPermission = !hasAutoRequestedNotifications.current;
          hasAutoRequestedNotifications.current = true;
          const pushToken = await registerForPushNotificationsAsync({
            requestPermission: shouldRequestPermission,
          })
            .then((registration) => registration.token)
            .catch(() => null);

          const result = await syncShoppingList(db, {
            localDevice: {
              deviceId,
              pushToken,
              language,
            },
          });
          if (!result) {
            pendingNotifyEvents.current.length = 0;
            setSyncStatus('disconnected');
            return;
          }

          setItems(await getShoppingItems(db));
          setErrorMessage(null);
          setSyncStatus('synced');

          const eventsToSend = pendingNotifyEvents.current.splice(0);
          if (eventsToSend.length > 0 && result.partnerDevices.length > 0) {
            void notifyPartnerDevices(result.partnerDevices, eventsToSend);
          }
        } catch (error) {
          console.error('Failed to sync shopping items.', error);
          setSyncStatus('error');
          setSyncError(error instanceof Error ? error.message : text.syncFailed);
        }
      } while (syncRequested.current);
    } finally {
      syncInProgress.current = false;
    }
  }, [db, language, text.syncFailed]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const triggerSyncOnPush = () => {
      void getDriveConnection(db)
        .then((connection) => {
          if (connection) {
            void syncList();
          }
        })
        .catch(() => {});
    };

    const handleNotificationResponse = (response: Notifications.NotificationResponse) => {
      triggerSyncOnPush();
      const data = response.notification.request.content.data;
      if (
        typeof data === 'object' &&
        data !== null &&
        (data.type === 'task_reminder' || data.type === 'task_update')
      ) {
        router.push('/tasks');
      }
    };

    const receivedSub = Notifications.addNotificationReceivedListener(triggerSyncOnPush);
    const responseSub = Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse,
    );
    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, [db, syncList]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getDriveConnection(db)
        .then((connection) => {
          if (!active) {
            return;
          }
          if (connection) {
            void syncList();
          } else {
            setSyncStatus('disconnected');
          }
        })
        .catch((error: unknown) => {
          console.error('Failed to load Google Drive connection for sync.', error);
          if (active) {
            setSyncStatus('error');
            setSyncError(error instanceof Error ? error.message : text.syncFailed);
          }
        });

      return () => {
        active = false;
      };
    }, [db, syncList, text.syncFailed]),
  );

  const activeItems = useMemo(() => items.filter((item) => !item.boughtAt), [items]);
  const boughtSections = useMemo(
    () =>
      getVisibleBoughtSections(items, language, {
        today: text.boughtToday,
        yesterday: text.boughtYesterday,
      }),
    [items, language, text.boughtToday, text.boughtYesterday],
  );
  const visibleBoughtCount = useMemo(
    () => boughtSections.reduce((total, section) => total + section.items.length, 0),
    [boughtSections],
  );
  const hasVisibleItems = activeItems.length > 0 || visibleBoughtCount > 0;
  const createdMetaLabels = useMemo(
    () => ({
      today: text.tasksDateToday,
      tomorrow: text.tasksDateTomorrow,
      yesterday: text.tasksDateYesterday,
      addedPrefix: text.createdAddedPrefix,
    }),
    [
      text.createdAddedPrefix,
      text.tasksDateToday,
      text.tasksDateTomorrow,
      text.tasksDateYesterday,
    ],
  );

  const triggerLightHaptic = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  };

  const handleAdd = async () => {
    const name = itemName.trim();
    if (!name || isSaving) {
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    try {
      await addShoppingItem(db, name);
      pendingNotifyEvents.current.push({ type: 'added', itemName: name });
      triggerLightHaptic();
      setItemName('');
      Keyboard.dismiss();
      await refreshItems();
      void syncList();
    } catch (error) {
      console.error('Failed to add shopping item.', error);
      setErrorMessage(text.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleBought = async (item: ShoppingItem) => {
    setErrorMessage(null);
    try {
      const nextBought = !item.boughtAt;
      await setShoppingItemBought(db, item.id, nextBought);
      if (nextBought) {
        pendingNotifyEvents.current.push({ type: 'bought', itemName: item.name });
      }
      triggerLightHaptic();
      await refreshItems();
      void syncList();
    } catch (error) {
      console.error('Failed to update shopping item.', error);
      setErrorMessage(text.saveError);
    }
  };

  const handleRemove = async (itemId: string) => {
    setErrorMessage(null);
    try {
      await removeShoppingItem(db, itemId);
      await refreshItems();
      void syncList();
    } catch (error) {
      console.error('Failed to remove shopping item.', error);
      setErrorMessage(text.saveError);
    }
  };

  const syncStatusLabel =
    syncStatus === 'checking'
      ? text.syncChecking
      : syncStatus === 'disconnected'
        ? text.syncDisconnected
        : syncStatus === 'syncing'
          ? text.syncInProgress
          : syncStatus === 'synced'
            ? text.syncCompleted
            : text.syncFailed;
  const syncStatusColor =
    syncStatus === 'error'
      ? theme.error
      : syncStatus === 'synced'
        ? theme.primary
        : theme.textSecondary;

  return (
    <SafeAreaView
      style={StyleSheet.flatten([styles.safeArea, { backgroundColor: theme.background }])}
      edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.topBar}>
            <View style={[styles.brandBadge, { backgroundColor: theme.backgroundSelected }]}>
              <View style={[styles.brandDot, { backgroundColor: theme.primary }]} />
              <Text style={[styles.brandText, { color: theme.primary }]}>{text.brand}</Text>
            </View>
            <Pressable
              accessibilityLabel={text.navSettings}
              accessibilityRole="button"
              onPress={() => router.push('/settings')}
              style={({ pressed }) => [
                styles.settingsButton,
                { backgroundColor: theme.surface, borderColor: theme.border },
                pressed && styles.pressed,
              ]}>
              <SymbolView
                name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
                size={19}
                tintColor={theme.text}
              />
            </Pressable>
          </View>

          <View style={styles.hero}>
            <Text style={[styles.title, { color: theme.text }]}>{text.heroTitle}</Text>
            <Text style={[styles.subtitle, { color: theme.textSecondary }]}>{text.heroSubtitle}</Text>
          </View>

          <View style={[styles.syncCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.syncStatusMain}>
              {syncStatus === 'checking' || syncStatus === 'syncing' ? (
                <ActivityIndicator color={theme.primary} size="small" />
              ) : (
                <View style={[styles.syncStatusDot, { backgroundColor: syncStatusColor }]} />
              )}
              <Text style={[styles.syncStatusLabel, { color: syncStatusColor }]}>
                {syncStatusLabel}
              </Text>
            </View>
            {syncStatus === 'error' && syncError ? (
              <Text selectable style={[styles.syncErrorText, { color: theme.error }]}>
                {syncError}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={syncStatus === 'checking' || syncStatus === 'syncing'}
              onPress={() =>
                syncStatus === 'disconnected'
                  ? router.push('/settings')
                  : void syncList()
              }
              style={({ pressed }) => [
                styles.syncAction,
                (syncStatus === 'checking' || syncStatus === 'syncing') && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.syncActionText, { color: theme.primary }]}>
                {syncStatus === 'disconnected' ? text.syncConnect : text.syncNow}
              </Text>
            </Pressable>
          </View>

          <View style={[styles.addCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.inputLabel, { color: theme.text }]}>{text.addLabel}</Text>
            <View style={styles.inputRow}>
              <TextInput
                accessibilityLabel={text.addLabel}
                maxLength={100}
                onChangeText={setItemName}
                onSubmitEditing={() => void handleAdd()}
                placeholder={text.itemPlaceholder}
                placeholderTextColor={theme.textMuted}
                returnKeyType="done"
                style={[
                  styles.input,
                  { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
                ]}
                value={itemName}
              />
              <Pressable
                accessibilityLabel={text.addButton}
                accessibilityRole="button"
                disabled={!itemName.trim() || isSaving}
                onPress={() => void handleAdd()}
                style={({ pressed }) => [
                  styles.addButton,
                  { backgroundColor: theme.primary },
                  (!itemName.trim() || isSaving) && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                {isSaving ? (
                  <ActivityIndicator color={theme.onPrimary} size="small" />
                ) : (
                  <SymbolView
                    name={{ ios: 'plus', android: 'add', web: 'add' }}
                    size={21}
                    tintColor={theme.onPrimary}
                  />
                )}
              </Pressable>
            </View>
          </View>

          <View style={styles.listHeader}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>{text.activeTitle}</Text>
            <Text style={[styles.count, { color: theme.textSecondary }]}>
              {activeItems.length} {text.listCountSuffix}
            </Text>
          </View>

          {errorMessage ? (
            <View style={[styles.errorCard, { backgroundColor: theme.errorSurface }]}>
              <Text style={[styles.errorText, { color: theme.error }]}>{errorMessage}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void refreshItems()}
                style={styles.retryButton}>
                <Text style={[styles.retryText, { color: theme.error }]}>{text.retry}</Text>
              </Pressable>
            </View>
          ) : null}

          {isLoading ? (
            <ActivityIndicator color={theme.primary} style={styles.loading} />
          ) : activeItems.length ? (
            <View style={styles.itemsList}>
              {activeItems.map((item) => (
                <ShoppingItemRow
                  createdMetaLabels={createdMetaLabels}
                  item={item}
                  key={item.id}
                  language={language}
                  onRemove={handleRemove}
                  onToggleBought={handleToggleBought}
                  text={text}
                />
              ))}
            </View>
          ) : (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={[styles.emptyIcon, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView
                  name={{ ios: 'basket', android: 'shopping_basket', web: 'shopping_basket' }}
                  size={25}
                  tintColor={theme.primary}
                />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {hasVisibleItems ? text.noActiveTitle : text.emptyTitle}
              </Text>
              <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
                {hasVisibleItems ? text.noActiveSubtitle : text.emptySubtitle}
              </Text>
            </View>
          )}

          {boughtSections.length ? (
            <>
              <View style={[styles.boughtDivider, { backgroundColor: theme.border }]} />
              <View style={styles.listHeader}>
                <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>{text.boughtTitle}</Text>
                <Text style={[styles.count, { color: theme.textMuted }]}>{visibleBoughtCount}</Text>
              </View>
              <View style={styles.boughtSections}>
                {boughtSections.map((section) => (
                  <View key={section.dateKey} style={styles.boughtSection}>
                    <Text style={[styles.dateSectionTitle, { color: theme.textMuted }]}>
                      {section.label}
                    </Text>
                    <View style={styles.itemsList}>
                      {section.items.map((item) => (
                        <ShoppingItemRow
                          createdMetaLabels={createdMetaLabels}
                          item={item}
                          key={item.id}
                          language={language}
                          onRemove={handleRemove}
                          onToggleBought={handleToggleBought}
                          text={text}
                        />
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

interface ShoppingItemRowProps {
  item: ShoppingItem;
  language: Language;
  createdMetaLabels: {
    today: string;
    tomorrow: string;
    yesterday: string;
    addedPrefix: string;
  };
  onToggleBought: (item: ShoppingItem) => void;
  onRemove: (id: string) => void;
  text: Translation;
}

function ShoppingItemRow({
  item,
  language,
  createdMetaLabels,
  onToggleBought,
  onRemove,
  text,
}: ShoppingItemRowProps) {
  const theme = useTheme();
  const isBought = Boolean(item.boughtAt);
  const createdMeta = formatCreatedMeta(
    item.createdBy,
    item.createdAt,
    language,
    createdMetaLabels,
  );

  return (
    <View style={[styles.itemCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Pressable
        accessibilityLabel={item.name}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isBought }}
        onPress={() => void onToggleBought(item)}
        style={({ pressed }) => [styles.itemToggle, pressed && styles.pressed]}>
        <View
          style={[
            styles.checkbox,
            { borderColor: isBought ? theme.primary : theme.borderStrong },
            isBought && { backgroundColor: theme.primary },
          ]}>
          {isBought ? (
            <SymbolView
              name={{ ios: 'checkmark', android: 'check', web: 'check' }}
              size={13}
              tintColor={theme.onPrimary}
            />
          ) : null}
        </View>
        <View style={styles.itemTextColumn}>
          <Text
            numberOfLines={2}
            style={[
              styles.itemName,
              { color: isBought ? theme.textMuted : theme.text },
              isBought && styles.itemNameBought,
            ]}>
            {item.name}
          </Text>
          {createdMeta ? (
            <Text numberOfLines={1} style={[styles.itemCreatedMeta, { color: theme.textMuted }]}>
              {createdMeta}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityLabel={`${text.removeItem}: ${item.name}`}
        accessibilityRole="button"
        onPress={() => void onRemove(item.id)}
        style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}>
        <SymbolView
          name={{ ios: 'xmark', android: 'close', web: 'close' }}
          size={16}
          tintColor={theme.textMuted}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 130,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 25,
  },
  brandBadge: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 18,
    gap: 7,
  },
  brandDot: { width: 7, height: 7, borderRadius: 4 },
  brandText: { fontSize: 11, letterSpacing: 1.5, fontWeight: '800' },
  settingsButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 15,
  },
  hero: { marginBottom: 25, gap: 6 },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.8 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  syncCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginBottom: 19,
    gap: 7,
  },
  syncStatusMain: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  syncStatusDot: { width: 9, height: 9, borderRadius: 5 },
  syncStatusLabel: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  syncErrorText: { fontSize: 11, lineHeight: 15 },
  syncAction: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', paddingHorizontal: 2 },
  syncActionText: { fontSize: 12, fontWeight: '700' },
  addCard: {
    borderRadius: 23,
    borderWidth: 1,
    padding: 16,
    marginBottom: 27,
  },
  inputLabel: { fontSize: 13, fontWeight: '700', marginBottom: 10 },
  inputRow: { flexDirection: 'row', gap: 10 },
  input: {
    flex: 1,
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  addButton: {
    width: 50,
    minHeight: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  count: { fontSize: 13, fontWeight: '600' },
  itemsList: { gap: 9 },
  itemCard: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 18,
    paddingLeft: 14,
    paddingRight: 8,
  },
  itemToggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 62,
    gap: 12,
    paddingVertical: 10,
  },
  checkbox: {
    width: 23,
    height: 23,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTextColumn: { flex: 1, gap: 2 },
  itemName: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  itemCreatedMeta: { fontSize: 12, lineHeight: 16 },
  itemNameBought: { textDecorationLine: 'line-through' },
  removeButton: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  emptyCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 22,
    paddingVertical: 26,
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 13,
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginBottom: 5 },
  emptySubtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  errorCard: {
    borderRadius: 14,
    padding: 13,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18 },
  retryButton: { padding: 4 },
  retryText: { fontSize: 13, fontWeight: '700' },
  loading: { marginTop: 25 },
  boughtDivider: { height: 1, marginTop: 27, marginBottom: 20 },
  boughtSections: { gap: 18 },
  boughtSection: { gap: 8 },
  dateSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
