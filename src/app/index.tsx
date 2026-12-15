import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ShoppingListEditorModal } from '@/components/shopping-list-editor-modal';
import type { Language, Translation } from '@/constants/translations';
import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { useSync } from '@/providers/sync-provider';
import {
  addShoppingItem,
  createShoppingList,
  getSelectedShoppingListId,
  getShoppingItems,
  getShoppingLists,
  moveShoppingItemToList,
  removeShoppingItem,
  removeShoppingList,
  saveSelectedShoppingListId,
  setShoppingItemBought,
  updateShoppingList,
  type ShoppingItem,
  type ShoppingList,
} from '@/storage/database';
import { formatCreatedMeta } from '@/utils/author';
import {
  DEFAULT_SHOPPING_LIST_ID,
  getVisibleBoughtSections,
  resolveItemListId,
  resolveShoppingLists,
  type ResolvedShoppingList,
} from '@/utils/shopping-list';

export default function ShoppingListScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { language, text } = useAppPreferences();
  const {
    syncStatus,
    syncError,
    syncVersion,
    triggerFocusSync,
    triggerEditSync,
    triggerManualSync,
    enqueueNotifyEvents,
  } = useSync();

  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [selectedListId, setSelectedListId] = useState<string>(DEFAULT_SHOPPING_LIST_ID);
  const [itemName, setItemName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingList, setIsSavingList] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [listModalVisible, setListModalVisible] = useState(false);
  const [editingList, setEditingList] = useState<ResolvedShoppingList | null>(null);
  const [movingItem, setMovingItem] = useState<ShoppingItem | null>(null);

  const loadLocalShoppingData = useCallback(async () => {
    const [loadedLists, loadedItems, savedSelectedId] = await Promise.all([
      getShoppingLists(db),
      getShoppingItems(db),
      getSelectedShoppingListId(db),
    ]);
    return { loadedLists, loadedItems, savedSelectedId };
  }, [db]);

  const refreshData = useCallback(async () => {
    try {
      const { loadedLists, loadedItems } = await loadLocalShoppingData();
      setShoppingLists(loadedLists);
      setItems(loadedItems);
      setErrorMessage(null);
    } catch (error) {
      console.error('Failed to load shopping items.', error);
      setErrorMessage(text.loadError);
    } finally {
      setIsLoading(false);
    }
  }, [loadLocalShoppingData, text.loadError]);

  useEffect(() => {
    let active = true;

    loadLocalShoppingData()
      .then(({ loadedLists, loadedItems, savedSelectedId }) => {
        if (active) {
          setShoppingLists(loadedLists);
          setItems(loadedItems);
          setSelectedListId(savedSelectedId);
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
  }, [loadLocalShoppingData, text.loadError]);

  useEffect(() => {
    if (syncVersion === 0) {
      return;
    }

    let active = true;
    loadLocalShoppingData()
      .then(({ loadedLists, loadedItems }) => {
        if (active) {
          setShoppingLists(loadedLists);
          setItems(loadedItems);
          setErrorMessage(null);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to reload synced shopping items.', error);
        if (active) {
          setErrorMessage(text.loadError);
        }
      });

    return () => {
      active = false;
    };
  }, [loadLocalShoppingData, syncVersion, text.loadError]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void getSelectedShoppingListId(db)
        .then((savedId) => {
          if (active) {
            setSelectedListId(savedId);
          }
        })
        .catch(() => {});
      void triggerFocusSync({ requestNotificationPermission: true });
      return () => {
        active = false;
      };
    }, [db, triggerFocusSync]),
  );

  const resolvedLists = useMemo(
    () => resolveShoppingLists(shoppingLists, text.defaultShoppingListName),
    [shoppingLists, text.defaultShoppingListName],
  );

  const activeListIds = useMemo(
    () => new Set(resolvedLists.map((list) => list.id)),
    [resolvedLists],
  );

  const activeList = useMemo(
    () => resolvedLists.find((list) => list.id === selectedListId) ?? resolvedLists[0],
    [resolvedLists, selectedListId],
  );

  const { activeCountByListId, totalItemCountByListId } = useMemo(() => {
    const activeCounts = new Map<string, number>();
    const totalCounts = new Map<string, number>();

    for (const item of items) {
      const effectiveListId = resolveItemListId(item.listId, activeListIds);
      totalCounts.set(effectiveListId, (totalCounts.get(effectiveListId) ?? 0) + 1);
      if (!item.boughtAt) {
        activeCounts.set(effectiveListId, (activeCounts.get(effectiveListId) ?? 0) + 1);
      }
    }

    return {
      activeCountByListId: activeCounts,
      totalItemCountByListId: totalCounts,
    };
  }, [activeListIds, items]);

  const currentListItems = useMemo(
    () => items.filter((item) => resolveItemListId(item.listId, activeListIds) === activeList.id),
    [activeList.id, activeListIds, items],
  );

  const activeItems = useMemo(
    () => currentListItems.filter((item) => !item.boughtAt),
    [currentListItems],
  );
  const boughtSections = useMemo(
    () =>
      getVisibleBoughtSections(currentListItems, language, {
        today: text.boughtToday,
        yesterday: text.boughtYesterday,
      }),
    [currentListItems, language, text.boughtToday, text.boughtYesterday],
  );
  const visibleBoughtCount = useMemo(
    () => boughtSections.reduce((total, section) => total + section.items.length, 0),
    [boughtSections],
  );
  const hasVisibleItems = activeItems.length > 0 || visibleBoughtCount > 0;
  const hasMultipleLists = resolvedLists.length > 1;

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

  const handleSelectList = (listId: string) => {
    setSelectedListId(listId);
    triggerLightHaptic();
    void saveSelectedShoppingListId(db, listId).catch(() => {});
  };

  const openNewListModal = () => {
    setEditingList(null);
    setListModalVisible(true);
  };

  const openEditListModal = (list: ResolvedShoppingList) => {
    setEditingList(list);
    setListModalVisible(true);
  };

  const handleSaveList = async (input: { name: string; color: string }) => {
    setIsSavingList(true);
    setErrorMessage(null);
    try {
      if (editingList) {
        await updateShoppingList(db, editingList.id, input);
      } else {
        const created = await createShoppingList(db, input);
        setSelectedListId(created.id);
        await saveSelectedShoppingListId(db, created.id);
      }
      setListModalVisible(false);
      setEditingList(null);
      triggerLightHaptic();
      await refreshData();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to save shopping list.', error);
      setErrorMessage(text.saveError);
    } finally {
      setIsSavingList(false);
    }
  };

  const handleDeleteList = async (listId: string) => {
    setIsSavingList(true);
    setErrorMessage(null);
    try {
      await removeShoppingList(db, listId);
      if (activeList.id === listId || selectedListId === listId) {
        setSelectedListId(DEFAULT_SHOPPING_LIST_ID);
        await saveSelectedShoppingListId(db, DEFAULT_SHOPPING_LIST_ID);
      }
      setListModalVisible(false);
      setEditingList(null);
      triggerLightHaptic();
      await refreshData();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to delete shopping list.', error);
      setErrorMessage(text.saveError);
    } finally {
      setIsSavingList(false);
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
      await addShoppingItem(db, name, activeList.id);
      enqueueNotifyEvents([
        {
          type: 'added',
          itemName: name,
          listId: activeList.id,
          listName: hasMultipleLists ? activeList.name : null,
        },
      ]);
      triggerLightHaptic();
      setItemName('');
      Keyboard.dismiss();
      await refreshData();
      void triggerEditSync();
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
        enqueueNotifyEvents([
          {
            type: 'bought',
            itemName: item.name,
            listId: activeList.id,
            listName: hasMultipleLists ? activeList.name : null,
          },
        ]);
      }
      triggerLightHaptic();
      await refreshData();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to update shopping item.', error);
      setErrorMessage(text.saveError);
    }
  };

  const handleMoveItem = async (item: ShoppingItem, targetListId: string) => {
    setMovingItem(null);
    setErrorMessage(null);
    try {
      await moveShoppingItemToList(db, item.id, targetListId);
      triggerLightHaptic();
      await refreshData();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to move shopping item.', error);
      setErrorMessage(text.saveError);
    }
  };

  const handleRemove = async (itemId: string) => {
    setErrorMessage(null);
    try {
      await removeShoppingItem(db, itemId);
      await refreshData();
      void triggerEditSync();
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

  const destinationLists = useMemo(() => {
    if (!movingItem) {
      return [];
    }
    const currentItemListId = resolveItemListId(movingItem.listId, activeListIds);
    return resolvedLists.filter((list) => list.id !== currentItemListId);
  }, [activeListIds, movingItem, resolvedLists]);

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
                  : void triggerManualSync()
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

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.listSwitcherContent}
            style={styles.listSwitcher}>
            {resolvedLists.map((list) => {
              const selected = list.id === activeList.id;
              const activeCount = activeCountByListId.get(list.id) ?? 0;
              return (
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  key={list.id}
                  onLongPress={() => openEditListModal(list)}
                  onPress={() => handleSelectList(list.id)}
                  style={({ pressed }) => [
                    styles.listChip,
                    selected
                      ? { backgroundColor: list.color, borderColor: list.color }
                      : { backgroundColor: theme.surface, borderColor: theme.border },
                    pressed && styles.pressed,
                  ]}>
                  <View
                    style={[
                      styles.listChipDot,
                      selected
                        ? { backgroundColor: '#FFFFFF', borderColor: 'rgba(255,255,255,0.45)' }
                        : { backgroundColor: list.color, borderColor: 'transparent' },
                    ]}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.listChipText,
                      { color: selected ? '#FFFFFF' : theme.text },
                    ]}>
                    {list.name}
                  </Text>
                  {activeCount > 0 ? (
                    <View
                      style={[
                        styles.listChipBadge,
                        {
                          backgroundColor: selected
                            ? 'rgba(255,255,255,0.24)'
                            : theme.backgroundSelected,
                        },
                      ]}>
                      <Text
                        style={[
                          styles.listChipBadgeText,
                          { color: selected ? '#FFFFFF' : theme.primary },
                        ]}>
                        {activeCount}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}

            <Pressable
              accessibilityRole="button"
              onPress={openNewListModal}
              style={({ pressed }) => [
                styles.newListChip,
                { backgroundColor: theme.surface, borderColor: theme.borderStrong },
                pressed && styles.pressed,
              ]}>
              <SymbolView
                name={{ ios: 'plus', android: 'add', web: 'add' }}
                size={15}
                tintColor={theme.primary}
              />
              <Text style={[styles.newListChipText, { color: theme.primary }]}>
                {text.newListButton}
              </Text>
            </Pressable>
          </ScrollView>

          <View style={[styles.addCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.addCardHeader}>
              <View style={styles.addCardLabelGroup}>
                <View style={[styles.addCardDot, { backgroundColor: activeList.color }]} />
                <Text numberOfLines={1} style={[styles.inputLabel, { color: theme.text }]}>
                  {hasMultipleLists ? `${text.addLabelToList}: ${activeList.name}` : text.addLabel}
                </Text>
              </View>
              <Pressable
                accessibilityLabel={text.editListAccessibility}
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => openEditListModal(activeList)}
                style={({ pressed }) => [
                  styles.editListButton,
                  { backgroundColor: theme.background, borderColor: theme.border },
                  pressed && styles.pressed,
                ]}>
                <SymbolView
                  name={{ ios: 'pencil', android: 'edit', web: 'edit' }}
                  size={14}
                  tintColor={theme.textSecondary}
                />
              </Pressable>
            </View>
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
                onPress={() => void refreshData()}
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
                  canMove={hasMultipleLists}
                  createdMetaLabels={createdMetaLabels}
                  item={item}
                  key={item.id}
                  language={language}
                  onRequestMove={setMovingItem}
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
                          canMove={hasMultipleLists}
                          createdMetaLabels={createdMetaLabels}
                          item={item}
                          key={item.id}
                          language={language}
                          onRequestMove={setMovingItem}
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

      <ShoppingListEditorModal
        isSaving={isSavingList}
        itemCount={editingList ? (totalItemCountByListId.get(editingList.id) ?? 0) : 0}
        list={editingList}
        onClose={() => {
          setListModalVisible(false);
          setEditingList(null);
        }}
        onDelete={handleDeleteList}
        onSave={handleSaveList}
        visible={listModalVisible}
      />

      <Modal
        animationType="fade"
        onRequestClose={() => setMovingItem(null)}
        transparent
        visible={movingItem !== null}>
        <View style={styles.moveOverlay}>
          <Pressable
            accessibilityLabel={text.taskCancelButton}
            onPress={() => setMovingItem(null)}
            style={styles.moveBackdrop}
          />
          <View
            style={[
              styles.moveSheet,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <View style={styles.moveHeader}>
              <Text style={[styles.moveTitle, { color: theme.text }]}>{text.moveItemTitle}</Text>
              {movingItem ? (
                <Text numberOfLines={1} style={[styles.moveSubtitle, { color: theme.textSecondary }]}>
                  {movingItem.name}
                </Text>
              ) : null}
            </View>
            <View style={styles.moveOptions}>
              {destinationLists.map((list) => (
                <Pressable
                  accessibilityRole="button"
                  key={list.id}
                  onPress={() => {
                    if (movingItem) {
                      void handleMoveItem(movingItem, list.id);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.moveOptionRow,
                    { backgroundColor: theme.background, borderColor: theme.border },
                    pressed && styles.pressed,
                  ]}>
                  <View style={[styles.moveOptionDot, { backgroundColor: list.color }]} />
                  <Text numberOfLines={1} style={[styles.moveOptionName, { color: theme.text }]}>
                    {list.name}
                  </Text>
                  <SymbolView
                    name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                    size={16}
                    tintColor={theme.textMuted}
                  />
                </Pressable>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setMovingItem(null)}
              style={({ pressed }) => [
                styles.moveCancelButton,
                { borderColor: theme.border },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.moveCancelText, { color: theme.textSecondary }]}>
                {text.taskCancelButton}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

interface ShoppingItemRowProps {
  item: ShoppingItem;
  language: Language;
  canMove: boolean;
  createdMetaLabels: {
    today: string;
    tomorrow: string;
    yesterday: string;
    addedPrefix: string;
  };
  onToggleBought: (item: ShoppingItem) => void;
  onRequestMove: (item: ShoppingItem) => void;
  onRemove: (id: string) => void;
  text: Translation;
}

function ShoppingItemRow({
  item,
  language,
  canMove,
  createdMetaLabels,
  onToggleBought,
  onRequestMove,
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
      {canMove ? (
        <Pressable
          accessibilityLabel={`${text.moveItemAccessibility}: ${item.name}`}
          accessibilityRole="button"
          onPress={() => onRequestMove(item)}
          style={({ pressed }) => [styles.actionIconButton, pressed && styles.pressed]}>
          <SymbolView
            name={{
              ios: 'arrow.left.arrow.right',
              android: 'swap_horiz',
              web: 'swap_horiz',
            }}
            size={16}
            tintColor={theme.textMuted}
          />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityLabel={`${text.removeItem}: ${item.name}`}
        accessibilityRole="button"
        onPress={() => void onRemove(item.id)}
        style={({ pressed }) => [styles.actionIconButton, pressed && styles.pressed]}>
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
    marginBottom: 16,
    gap: 7,
  },
  syncStatusMain: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  syncStatusDot: { width: 9, height: 9, borderRadius: 5 },
  syncStatusLabel: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  syncErrorText: { fontSize: 11, lineHeight: 15 },
  syncAction: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', paddingHorizontal: 2 },
  syncActionText: { fontSize: 12, fontWeight: '700' },
  listSwitcher: {
    marginBottom: 16,
  },
  listSwitcherContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  listChip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    borderRadius: 20,
    borderWidth: 1,
    maxWidth: 210,
  },
  listChipDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1,
  },
  listChipText: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  listChipBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listChipBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  newListChip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    borderRadius: 20,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  newListChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  addCard: {
    borderRadius: 23,
    borderWidth: 1,
    padding: 16,
    marginBottom: 27,
  },
  addCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  addCardLabelGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addCardDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  inputLabel: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  editListButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  actionIconButton: { width: 38, height: 44, alignItems: 'center', justifyContent: 'center' },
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
  moveOverlay: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  moveBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  moveSheet: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  moveHeader: {
    gap: 4,
  },
  moveTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  moveSubtitle: {
    fontSize: 13,
  },
  moveOptions: {
    gap: 8,
  },
  moveOptionRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  moveOptionDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  moveOptionName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  moveCancelButton: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moveCancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
