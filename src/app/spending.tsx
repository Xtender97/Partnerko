import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BudgetEditorModal } from '@/components/budget-editor-modal';
import { ExpenseEditorModal } from '@/components/expense-editor-modal';
import { ReceiptScannerModal } from '@/components/receipt-scanner-modal';
import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { syncShoppingList } from '@/services/google-drive';
import { registerForPushNotificationsAsync } from '@/services/notifications';
import {
  createExpense,
  createExpenseCategory,
  createExpensesBatch,
  getDriveConnection,
  getExpenseCategories,
  getExpenses,
  getMonthlyBudgets,
  getOrCreateDeviceId,
  removeExpense,
  saveMonthlyBudgetsForMonth,
  updateExpense,
  type ExpenseCategory,
  type ExpenseInput,
  type ExpenseItem,
  type MonthlyBudget,
} from '@/storage/database';
import { formatCreatedMeta } from '@/utils/author';
import {
  calculateBudgetProgress,
  formatMonthLabel,
  formatQuantity,
  formatRsd,
  getAllCategories,
  getMonthKey,
  groupExpensesByDate,
  resolveCategory,
  roundRsdAmount,
  shiftMonthKey,
} from '@/utils/spending';

type SyncStatus = 'checking' | 'disconnected' | 'syncing' | 'synced' | 'error';

export default function SpendingScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { language, text } = useAppPreferences();

  const [selectedMonth, setSelectedMonth] = useState(() => getMonthKey(new Date()));
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [customCategories, setCustomCategories] = useState<ExpenseCategory[]>([]);
  const [budgets, setBudgets] = useState<MonthlyBudget[]>([]);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string | null>(null);
  const [expandedReceiptIds, setExpandedReceiptIds] = useState<Record<string, boolean>>({});

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('checking');
  const [syncError, setSyncError] = useState<string | null>(null);

  const [expenseModalVisible, setExpenseModalVisible] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [budgetModalVisible, setBudgetModalVisible] = useState(false);
  const [scannerModalVisible, setScannerModalVisible] = useState(false);

  const syncInProgress = useRef(false);
  const syncRequested = useRef(false);

  const currentMonthKey = getMonthKey(new Date());

  const dateLabels = useMemo(
    () => ({
      today: text.tasksDateToday,
      yesterday: text.tasksDateYesterday,
    }),
    [text.tasksDateToday, text.tasksDateYesterday],
  );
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

  const loadLocalSpendingData = useCallback(async () => {
    const [loadedExpenses, loadedCategories, loadedBudgets] = await Promise.all([
      getExpenses(db),
      getExpenseCategories(db),
      getMonthlyBudgets(db),
    ]);
    return { loadedExpenses, loadedCategories, loadedBudgets };
  }, [db]);

  const refreshSpendingData = useCallback(async () => {
    try {
      const { loadedExpenses, loadedCategories, loadedBudgets } = await loadLocalSpendingData();
      setExpenses(loadedExpenses);
      setCustomCategories(loadedCategories);
      setBudgets(loadedBudgets);
      setErrorMessage(null);
    } catch (error) {
      console.error('Failed to load spending data.', error);
      setErrorMessage(text.spendingLoadError);
    } finally {
      setIsLoading(false);
    }
  }, [loadLocalSpendingData, text.spendingLoadError]);

  useEffect(() => {
    let active = true;
    loadLocalSpendingData()
      .then(({ loadedExpenses, loadedCategories, loadedBudgets }) => {
        if (!active) {
          return;
        }
        setExpenses(loadedExpenses);
        setCustomCategories(loadedCategories);
        setBudgets(loadedBudgets);
        setErrorMessage(null);
      })
      .catch((error: unknown) => {
        console.error('Failed to load spending data.', error);
        if (active) {
          setErrorMessage(text.spendingLoadError);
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
  }, [loadLocalSpendingData, text.spendingLoadError]);

  const syncSpending = useCallback(async () => {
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
          const registration = await registerForPushNotificationsAsync({
            requestPermission: false,
          }).catch(() => null);

          const result = await syncShoppingList(db, {
            localDevice: {
              deviceId,
              pushToken: registration?.token ?? null,
              language,
            },
          });
          if (!result) {
            setSyncStatus('disconnected');
            return;
          }

          const { loadedExpenses, loadedCategories, loadedBudgets } =
            await loadLocalSpendingData();
          setExpenses(loadedExpenses);
          setCustomCategories(loadedCategories);
          setBudgets(loadedBudgets);
          setErrorMessage(null);
          setSyncStatus('synced');
        } catch (error) {
          console.error('Failed to sync spending data.', error);
          setSyncStatus('error');
          setSyncError(error instanceof Error ? error.message : text.spendingSyncFailed);
        }
      } while (syncRequested.current);
    } finally {
      syncInProgress.current = false;
    }
  }, [db, language, loadLocalSpendingData, text.spendingSyncFailed]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const triggerSyncOnPush = () => {
      void getDriveConnection(db)
        .then((connection) => {
          if (connection) {
            void syncSpending();
          }
        })
        .catch(() => {});
    };

    const receivedSub = Notifications.addNotificationReceivedListener(triggerSyncOnPush);
    const responseSub = Notifications.addNotificationResponseReceivedListener(triggerSyncOnPush);
    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, [db, syncSpending]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getDriveConnection(db)
        .then((connection) => {
          if (!active) {
            return;
          }
          if (connection) {
            void syncSpending();
          } else {
            setSyncStatus('disconnected');
          }
        })
        .catch((error: unknown) => {
          console.error('Failed to load Google Drive connection for spending.', error);
          if (active) {
            setSyncStatus('error');
            setSyncError(error instanceof Error ? error.message : text.spendingSyncFailed);
          }
        });

      return () => {
        active = false;
      };
    }, [db, syncSpending, text.spendingSyncFailed]),
  );

  const triggerLightHaptic = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  };

  const monthExpenses = useMemo(
    () => expenses.filter((expense) => getMonthKey(expense.spentAt) === selectedMonth),
    [expenses, selectedMonth],
  );

  const monthTotal = useMemo(
    () => roundRsdAmount(monthExpenses.reduce((sum, expense) => sum + expense.amount, 0)),
    [monthExpenses],
  );

  const monthBudgets = useMemo(
    () => budgets.filter((budget) => budget.month === selectedMonth),
    [budgets, selectedMonth],
  );

  const householdLimit = useMemo(
    () => monthBudgets.find((budget) => budget.categoryId === null)?.amount ?? null,
    [monthBudgets],
  );

  const householdProgress = useMemo(
    () => calculateBudgetProgress(monthTotal, householdLimit),
    [householdLimit, monthTotal],
  );

  const categoryLimitById = useMemo(() => {
    const map = new Map<string, number>();
    for (const budget of monthBudgets) {
      if (budget.categoryId) {
        map.set(budget.categoryId, budget.amount);
      }
    }
    return map;
  }, [monthBudgets]);

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const expense of monthExpenses) {
      const prev = totals.get(expense.categoryId) ?? 0;
      totals.set(expense.categoryId, roundRsdAmount(prev + expense.amount));
    }

    const categories = getAllCategories(customCategories, language);
    return categories
      .map((category) => {
        const spent = totals.get(category.id) ?? 0;
        const limit = categoryLimitById.get(category.id) ?? null;
        return {
          category,
          spent,
          limit,
          progress: calculateBudgetProgress(spent, limit),
        };
      })
      .filter((entry) => entry.spent > 0 || entry.limit !== null)
      .sort((first, second) => second.spent - first.spent);
  }, [categoryLimitById, customCategories, language, monthExpenses]);

  const visibleExpenses = useMemo(() => {
    if (!selectedCategoryFilter) {
      return monthExpenses;
    }
    return monthExpenses.filter((expense) => expense.categoryId === selectedCategoryFilter);
  }, [monthExpenses, selectedCategoryFilter]);

  const groupedExpenses = useMemo(
    () => groupExpensesByDate(visibleExpenses, language, dateLabels),
    [dateLabels, language, visibleExpenses],
  );

  const relatedReceiptExpenses = useMemo(() => {
    const invoiceNumber = editingExpense?.receiptInvoiceNumber;
    if (!invoiceNumber) {
      return [];
    }
    return expenses.filter((item) => item.receiptInvoiceNumber === invoiceNumber);
  }, [editingExpense?.receiptInvoiceNumber, expenses]);

  const handleSaveExpense = async (input: ExpenseInput) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      if (editingExpense) {
        await updateExpense(db, editingExpense.id, input);
      } else {
        await createExpense(db, input);
        setSelectedMonth(getMonthKey(input.spentAt));
      }
      setExpenseModalVisible(false);
      setEditingExpense(null);
      triggerLightHaptic();
      await refreshSpendingData();
      void syncSpending();
    } catch (error) {
      console.error('Failed to save expense.', error);
      setErrorMessage(text.spendingSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteExpense = async (expenseId: string) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await removeExpense(db, expenseId);
      setExpenseModalVisible(false);
      setEditingExpense(null);
      triggerLightHaptic();
      await refreshSpendingData();
      void syncSpending();
    } catch (error) {
      console.error('Failed to delete expense.', error);
      setErrorMessage(text.spendingSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveBudgets = async (
    entries: { categoryId: string | null; amount: number | null }[],
  ) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await saveMonthlyBudgetsForMonth(db, selectedMonth, entries);
      setBudgetModalVisible(false);
      triggerLightHaptic();
      await refreshSpendingData();
      void syncSpending();
    } catch (error) {
      console.error('Failed to save monthly budgets.', error);
      setErrorMessage(text.spendingSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateCategory = async (input: { name: string; color: string }) => {
    const created = await createExpenseCategory(db, input);
    await refreshSpendingData();
    void syncSpending();
    return created;
  };

  const handleImportReceiptSingle = async (input: ExpenseInput) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await createExpense(db, input);
      setSelectedMonth(getMonthKey(input.spentAt));
      setSelectedCategoryFilter(null);
      setScannerModalVisible(false);
      triggerLightHaptic();
      await refreshSpendingData();
      void syncSpending();
    } catch (error) {
      console.error('Failed to import receipt.', error);
      setErrorMessage(text.spendingSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportReceiptSplit = async (inputs: ExpenseInput[]) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await createExpensesBatch(db, inputs);
      if (inputs[0]) {
        setSelectedMonth(getMonthKey(inputs[0].spentAt));
      }
      setSelectedCategoryFilter(null);
      setScannerModalVisible(false);
      triggerLightHaptic();
      await refreshSpendingData();
      void syncSpending();
    } catch (error) {
      console.error('Failed to split and import receipt.', error);
      setErrorMessage(text.spendingSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const toggleReceiptItems = (expenseId: string) => {
    setExpandedReceiptIds((prev) => ({ ...prev, [expenseId]: !prev[expenseId] }));
  };

  const syncStatusLabel =
    syncStatus === 'checking'
      ? text.syncChecking
      : syncStatus === 'disconnected'
        ? text.spendingSyncDisconnected
        : syncStatus === 'syncing'
          ? text.syncInProgress
          : syncStatus === 'synced'
            ? text.spendingSyncCompleted
            : text.spendingSyncFailed;
  const syncStatusColor =
    syncStatus === 'error'
      ? theme.error
      : syncStatus === 'synced'
        ? theme.primary
        : theme.textSecondary;

  const progressFillColor = householdProgress.isOverBudget
    ? theme.error
    : householdProgress.isNearLimit
      ? theme.accent
      : theme.primary;
  const progressBarPercent = Math.min(100, Math.round(householdProgress.ratio * 100));

  return (
    <SafeAreaView
      style={StyleSheet.flatten([styles.safeArea, { backgroundColor: theme.background }])}
      edges={['top']}>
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
          <Text style={[styles.title, { color: theme.text }]}>{text.spendingHeroTitle}</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {text.spendingHeroSubtitle}
          </Text>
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
              syncStatus === 'disconnected' ? router.push('/settings') : void syncSpending()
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

        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setScannerModalVisible(true)}
            style={({ pressed }) => [
              styles.primaryActionButton,
              { backgroundColor: theme.primary },
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name={{ ios: 'qrcode.viewfinder', android: 'qr_code_scanner', web: 'qr_code_scanner' }}
              size={19}
              tintColor={theme.onPrimary}
            />
            <Text style={[styles.primaryActionText, { color: theme.onPrimary }]}>
              {text.spendingScanReceiptButton}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setEditingExpense(null);
              setExpenseModalVisible(true);
            }}
            style={({ pressed }) => [
              styles.secondaryActionButton,
              { backgroundColor: theme.surface, borderColor: theme.borderStrong },
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name={{ ios: 'plus', android: 'add', web: 'add' }}
              size={19}
              tintColor={theme.primary}
            />
            <Text style={[styles.secondaryActionText, { color: theme.primary }]}>
              {text.spendingAddButton}
            </Text>
          </Pressable>
        </View>

        <View
          style={[
            styles.monthSwitcher,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSelectedMonth((prev) => shiftMonthKey(prev, -1));
              setSelectedCategoryFilter(null);
            }}
            style={({ pressed }) => [styles.monthArrowButton, pressed && styles.pressed]}>
            <SymbolView
              name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
              size={18}
              tintColor={theme.text}
            />
          </Pressable>

          <View style={styles.monthLabelWrap}>
            <Text style={[styles.monthLabel, { color: theme.text }]}>
              {formatMonthLabel(selectedMonth, language)}
            </Text>
            {selectedMonth !== currentMonthKey ? (
              <Pressable
                onPress={() => {
                  setSelectedMonth(currentMonthKey);
                  setSelectedCategoryFilter(null);
                }}>
                <Text style={[styles.jumpMonthText, { color: theme.primary }]}>
                  {text.spendingJumpCurrentMonth}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSelectedMonth((prev) => shiftMonthKey(prev, 1));
              setSelectedCategoryFilter(null);
            }}
            style={({ pressed }) => [styles.monthArrowButton, pressed && styles.pressed]}>
            <SymbolView
              name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
              size={18}
              tintColor={theme.text}
            />
          </Pressable>
        </View>

        <View style={[styles.summaryCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.summaryTopRow}>
            <View style={styles.flex}>
              <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
                {text.spendingMonthTotalLabel}
              </Text>
              <Text style={[styles.summaryAmount, { color: theme.text }]}>
                {formatRsd(monthTotal, language)}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setBudgetModalVisible(true)}
              style={({ pressed }) => [
                styles.budgetButton,
                { backgroundColor: theme.backgroundSelected },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.budgetButtonText, { color: theme.primary }]}>
                {householdLimit !== null || categoryLimitById.size > 0
                  ? text.spendingEditBudgetButton
                  : text.spendingSetBudgetButton}
              </Text>
            </Pressable>
          </View>

          {householdProgress.limit !== null ? (
            <View style={styles.budgetProgressBlock}>
              <View style={[styles.progressTrack, { backgroundColor: theme.background }]}>
                <View
                  style={[
                    styles.progressFill,
                    { backgroundColor: progressFillColor, width: `${progressBarPercent}%` },
                  ]}
                />
              </View>
              <View style={styles.budgetMetaRow}>
                <Text style={[styles.budgetMetaText, { color: theme.textSecondary }]}>
                  {formatRsd(householdProgress.limit, language)}
                </Text>
                <Text
                  style={[
                    styles.budgetMetaText,
                    {
                      color: householdProgress.isOverBudget ? theme.error : theme.primary,
                      fontWeight: '700',
                    },
                  ]}>
                  {householdProgress.isOverBudget
                    ? `${text.spendingBudgetOverLabel}: ${formatRsd(Math.abs(householdProgress.remaining ?? 0), language)}`
                    : `${text.spendingBudgetRemainingLabel}: ${formatRsd(householdProgress.remaining ?? 0, language)}`}
                </Text>
              </View>
            </View>
          ) : (
            <Text style={[styles.budgetUnsetText, { color: theme.textMuted }]}>
              {text.spendingBudgetUnset}
            </Text>
          )}
        </View>

        {categoryTotals.length > 0 ? (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                {text.spendingCategoriesTitle}
              </Text>
              {selectedCategoryFilter ? (
                <Pressable onPress={() => setSelectedCategoryFilter(null)}>
                  <Text style={[styles.filterClearText, { color: theme.primary }]}>
                    {text.spendingFilterClear}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.categoryList}>
              {categoryTotals.map((entry) => {
                const isSelected = selectedCategoryFilter === entry.category.id;
                const fillColor = entry.progress.isOverBudget
                  ? theme.error
                  : entry.progress.isNearLimit
                    ? theme.accent
                    : entry.category.color;
                const fillWidth = Math.min(100, Math.round(entry.progress.ratio * 100));

                return (
                  <Pressable
                    key={entry.category.id}
                    onPress={() =>
                      setSelectedCategoryFilter((prev) =>
                        prev === entry.category.id ? null : entry.category.id,
                      )
                    }
                    style={({ pressed }) => [
                      styles.categoryRow,
                      isSelected && {
                        backgroundColor: theme.backgroundSelected,
                        borderRadius: 12,
                        paddingHorizontal: 8,
                        marginHorizontal: -8,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <View style={styles.categoryRowTop}>
                      <View style={styles.categoryNameWrap}>
                        <View
                          style={[styles.categoryDot, { backgroundColor: entry.category.color }]}
                        />
                        <Text numberOfLines={1} style={[styles.categoryName, { color: theme.text }]}>
                          {entry.category.name}
                        </Text>
                      </View>
                      <Text style={[styles.categoryAmount, { color: theme.text }]}>
                        {formatRsd(entry.spent, language)}
                        {entry.limit !== null ? (
                          <Text style={{ color: theme.textMuted, fontWeight: '500' }}>
                            {` / ${formatRsd(entry.limit, language)}`}
                          </Text>
                        ) : null}
                      </Text>
                    </View>
                    {entry.limit !== null ? (
                      <View style={[styles.miniProgressTrack, { backgroundColor: theme.background }]}>
                        <View
                          style={[
                            styles.progressFill,
                            { backgroundColor: fillColor, width: `${fillWidth}%` },
                          ]}
                        />
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={[styles.errorCard, { backgroundColor: theme.errorSurface }]}>
            <Text style={[styles.errorText, { color: theme.error }]}>{errorMessage}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void refreshSpendingData()}
              style={styles.retryButton}>
              <Text style={[styles.retryText, { color: theme.error }]}>{text.retry}</Text>
            </Pressable>
          </View>
        ) : null}

        {isLoading ? (
          <ActivityIndicator color={theme.primary} style={styles.loading} />
        ) : groupedExpenses.length > 0 ? (
          <View style={styles.groupsStack}>
            {groupedExpenses.map((group) => (
              <View key={group.dateKey} style={styles.dateGroup}>
                <View style={styles.dateGroupHeader}>
                  <Text style={[styles.dateGroupLabel, { color: theme.textSecondary }]}>
                    {group.label}
                  </Text>
                  <Text style={[styles.dateGroupTotal, { color: theme.textSecondary }]}>
                    {formatRsd(group.totalAmount, language)}
                  </Text>
                </View>

                <View style={styles.expenseStack}>
                  {group.expenses.map((expense) => {
                    const category = resolveCategory(
                      expense.categoryId,
                      customCategories,
                      language,
                    );
                    const receiptItems = expense.receiptItems;
                    const hasItems = Boolean(receiptItems && receiptItems.length > 0);
                    const isExpanded = Boolean(expandedReceiptIds[expense.id]);
                    const createdMeta = formatCreatedMeta(
                      expense.createdBy,
                      expense.createdAt,
                      language,
                      createdMetaLabels,
                    );

                    return (
                      <View
                        key={expense.id}
                        style={[
                          styles.expenseCard,
                          { backgroundColor: theme.surface, borderColor: theme.border },
                        ]}>
                        <View style={styles.expenseMainRow}>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              setEditingExpense(expense);
                              setExpenseModalVisible(true);
                            }}
                            style={({ pressed }) => [
                              styles.expenseBodyPressable,
                              pressed && styles.pressed,
                            ]}>
                            <View style={styles.expenseTitleRow}>
                              <View style={styles.expenseLeft}>
                                <View
                                  style={[styles.categoryDot, { backgroundColor: category.color }]}
                                />
                                <Text
                                  numberOfLines={1}
                                  style={[styles.expenseTitle, { color: theme.text }]}>
                                  {expense.title}
                                </Text>
                              </View>
                              <Text style={[styles.expenseAmount, { color: theme.text }]}>
                                {formatRsd(expense.amount, language)}
                              </Text>
                            </View>

                            <View style={styles.expenseMetaRow}>
                              <View
                                style={[
                                  styles.categoryPill,
                                  { backgroundColor: theme.backgroundSelected },
                                ]}>
                                <Text style={[styles.categoryPillText, { color: category.color }]}>
                                  {category.name}
                                </Text>
                              </View>
                              {expense.receiptInvoiceNumber ? (
                                <View
                                  style={[
                                    styles.receiptPill,
                                    { backgroundColor: theme.background },
                                  ]}>
                                  <SymbolView
                                    name={{
                                      ios: 'qrcode',
                                      android: 'qr_code_2',
                                      web: 'qr_code_2',
                                    }}
                                    size={12}
                                    tintColor={theme.textSecondary}
                                  />
                                  <Text
                                    style={[
                                      styles.receiptPillText,
                                      { color: theme.textSecondary },
                                    ]}>
                                    {receiptItems
                                      ? `${receiptItems.length} ${text.spendingReceiptItemsCount}`
                                      : expense.receiptInvoiceNumber}
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            {expense.notes ? (
                              <Text
                                numberOfLines={2}
                                style={[styles.expenseNotes, { color: theme.textSecondary }]}>
                                {expense.notes}
                              </Text>
                            ) : null}

                            {createdMeta ? (
                              <Text
                                numberOfLines={1}
                                style={[styles.expenseCreatedMeta, { color: theme.textMuted }]}>
                                {createdMeta}
                              </Text>
                            ) : null}
                          </Pressable>

                          <Pressable
                            accessibilityLabel={`${text.spendingRemoveAccessibility}: ${expense.title}`}
                            accessibilityRole="button"
                            onPress={() => void handleDeleteExpense(expense.id)}
                            style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}>
                            <SymbolView
                              name={{ ios: 'xmark', android: 'close', web: 'close' }}
                              size={16}
                              tintColor={theme.textMuted}
                            />
                          </Pressable>
                        </View>

                        {hasItems && receiptItems ? (
                          <View
                            style={[styles.receiptItemsSection, { borderTopColor: theme.border }]}>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => toggleReceiptItems(expense.id)}
                              style={styles.expandItemsButton}>
                              <Text style={[styles.expandItemsText, { color: theme.primary }]}>
                                {isExpanded ? text.spendingHideItems : text.spendingShowItems} (
                                {receiptItems.length})
                              </Text>
                              <SymbolView
                                name={{
                                  ios: isExpanded ? 'chevron.up' : 'chevron.down',
                                  android: isExpanded ? 'expand_less' : 'expand_more',
                                  web: isExpanded ? 'expand_less' : 'expand_more',
                                }}
                                size={16}
                                tintColor={theme.primary}
                              />
                            </Pressable>

                            {isExpanded ? (
                              <View style={styles.receiptItemsList}>
                                {receiptItems.map((item, idx) => (
                                  <View key={`${idx}-${item.name}`} style={styles.receiptItemRow}>
                                    <Text
                                      numberOfLines={2}
                                      style={[styles.receiptItemName, { color: theme.text }]}>
                                      {item.name} · {formatQuantity(item.quantity, language)} ×{' '}
                                      {formatRsd(item.unitPrice, language)}
                                    </Text>
                                    <Text
                                      style={[
                                        styles.receiptItemTotal,
                                        { color: theme.textSecondary },
                                      ]}>
                                      {formatRsd(item.totalPrice, language)}
                                    </Text>
                                  </View>
                                ))}
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View
            style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {text.spendingNoExpensesTitle}
            </Text>
            <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
              {text.spendingNoExpensesSubtitle}
            </Text>
          </View>
        )}
      </ScrollView>

      <ExpenseEditorModal
        customCategories={customCategories}
        defaultMonthKey={selectedMonth}
        expense={editingExpense}
        isSaving={isSaving}
        onClose={() => {
          setExpenseModalVisible(false);
          setEditingExpense(null);
        }}
        onCreateCategory={handleCreateCategory}
        onDelete={handleDeleteExpense}
        onSave={handleSaveExpense}
        relatedReceiptExpenses={relatedReceiptExpenses}
        visible={expenseModalVisible}
      />

      <BudgetEditorModal
        budgets={budgets}
        customCategories={customCategories}
        isSaving={isSaving}
        monthKey={selectedMonth}
        onClose={() => setBudgetModalVisible(false)}
        onSave={handleSaveBudgets}
        visible={budgetModalVisible}
      />

      <ReceiptScannerModal
        customCategories={customCategories}
        isSaving={isSaving}
        onClose={() => setScannerModalVisible(false)}
        onCreateCategory={handleCreateCategory}
        onImportSingle={handleImportReceiptSingle}
        onImportSplit={handleImportReceiptSplit}
        visible={scannerModalVisible}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  flex: { flex: 1 },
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
  hero: { marginBottom: 22, gap: 6 },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.8 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  syncCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginBottom: 14,
    gap: 6,
  },
  syncStatusMain: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  syncStatusDot: { width: 9, height: 9, borderRadius: 5 },
  syncStatusLabel: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  syncErrorText: { fontSize: 11, lineHeight: 15 },
  syncAction: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', paddingHorizontal: 2 },
  syncActionText: { fontSize: 12, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  primaryActionButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  primaryActionText: { fontSize: 14, fontWeight: '700' },
  secondaryActionButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  secondaryActionText: { fontSize: 14, fontWeight: '700' },
  monthSwitcher: {
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 8,
    marginBottom: 14,
  },
  monthArrowButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabelWrap: { alignItems: 'center', gap: 2 },
  monthLabel: { fontSize: 16, fontWeight: '700' },
  jumpMonthText: { fontSize: 12, fontWeight: '700' },
  summaryCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    marginBottom: 14,
    gap: 12,
  },
  summaryTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  summaryLabel: { fontSize: 13, fontWeight: '600' },
  summaryAmount: { fontSize: 28, fontWeight: '800', letterSpacing: -0.6, marginTop: 2 },
  budgetButton: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  budgetButtonText: { fontSize: 13, fontWeight: '700' },
  budgetProgressBlock: { gap: 8 },
  progressTrack: { height: 10, borderRadius: 5, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 5 },
  budgetMetaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  budgetMetaText: { fontSize: 12 },
  budgetUnsetText: { fontSize: 13 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 18,
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  filterClearText: { fontSize: 13, fontWeight: '700' },
  categoryList: { gap: 10 },
  categoryRow: { gap: 6, paddingVertical: 4 },
  categoryRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  categoryNameWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  categoryDot: { width: 9, height: 9, borderRadius: 4.5 },
  categoryName: { flex: 1, fontSize: 14, fontWeight: '600' },
  categoryAmount: { fontSize: 14, fontWeight: '700' },
  miniProgressTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  errorCard: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  errorText: { flex: 1, fontSize: 13, fontWeight: '600' },
  retryButton: { paddingHorizontal: 8, paddingVertical: 4 },
  retryText: { fontSize: 13, fontWeight: '700' },
  loading: { marginTop: 24 },
  groupsStack: { gap: 18 },
  dateGroup: { gap: 8 },
  dateGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  dateGroupLabel: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  dateGroupTotal: { fontSize: 13, fontWeight: '700' },
  expenseStack: { gap: 10 },
  expenseCard: { borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  expenseMainRow: { flexDirection: 'row', alignItems: 'flex-start' },
  expenseBodyPressable: { flex: 1, padding: 14, gap: 8 },
  expenseTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  expenseLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  expenseTitle: { flex: 1, fontSize: 16, fontWeight: '700' },
  expenseAmount: { fontSize: 16, fontWeight: '800' },
  expenseMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  categoryPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  categoryPillText: { fontSize: 12, fontWeight: '700' },
  receiptPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  receiptPillText: { fontSize: 11, fontWeight: '600' },
  expenseNotes: { fontSize: 13, lineHeight: 18 },
  expenseCreatedMeta: { fontSize: 12, lineHeight: 16 },
  removeButton: { padding: 14 },
  receiptItemsSection: { borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  expandItemsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  expandItemsText: { fontSize: 13, fontWeight: '700' },
  receiptItemsList: { gap: 6, paddingTop: 2 },
  receiptItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  receiptItemName: { flex: 1, fontSize: 12, lineHeight: 17 },
  receiptItemTotal: { fontSize: 12, fontWeight: '700' },
  emptyCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
});
