import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TaskEditorModal } from '@/components/task-editor-modal';
import type { Translation } from '@/constants/translations';
import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { useSync } from '@/providers/sync-provider';
import {
  getAndroidExactTimingStatus,
  getNotificationStatus,
  reconcileTaskReminders,
  registerForPushNotificationsAsync,
  requestDisableBatteryOptimization,
  requestExactAlarmPermission,
  type AndroidExactTimingStatus,
  type NotificationPermissionState,
} from '@/services/notifications';
import {
  createTask,
  getDriveConnection,
  getTasks,
  removeTask,
  restoreTaskRecurrenceState,
  toggleTaskCompletion,
  updateTask,
  type PreviousTaskRecurrenceState,
  type TaskInput,
  type TaskItem,
} from '@/storage/database';
import { formatCreatedMeta } from '@/utils/author';
import { isSameInstant } from '@/utils/task-schedule';
import {
  formatRecurrenceLabel,
  formatTaskDateTime,
  isTaskOverdue,
  sortActiveTasks,
  sortCompletedTasks,
} from '@/utils/tasks';

interface RecurringUndoBanner {
  taskId: string;
  title: string;
  nextDueAt: string | null;
  previousState: PreviousTaskRecurrenceState;
}

export default function TasksScreen() {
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
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [pendingDeleteTask, setPendingDeleteTask] = useState<TaskItem | null>(null);
  const [undoBanner, setUndoBanner] = useState<RecurringUndoBanner | null>(null);
  const [notificationStatus, setNotificationStatus] =
    useState<NotificationPermissionState>('undetermined');
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [isEnablingNotifications, setIsEnablingNotifications] = useState(false);
  const [androidTiming, setAndroidTiming] = useState<AndroidExactTimingStatus>({
    exactAlarm: 'unsupported',
    canAskExactAlarm: false,
    batteryOptimization: 'unsupported',
  });
  const [isFixingAndroidTiming, setIsFixingAndroidTiming] = useState(false);

  const dateLabels = useMemo(
    () => ({
      today: text.tasksDateToday,
      tomorrow: text.tasksDateTomorrow,
      yesterday: text.tasksDateYesterday,
    }),
    [text.tasksDateToday, text.tasksDateTomorrow, text.tasksDateYesterday],
  );

  const refreshPermissionStatus = useCallback(async () => {
    try {
      const [next, timing] = await Promise.all([
        getNotificationStatus(),
        getAndroidExactTimingStatus(),
      ]);
      setNotificationStatus(next.status);
      setCanAskAgain(next.canAskAgain);
      setAndroidTiming(timing);
      return next;
    } catch {
      return null;
    }
  }, []);

  const refreshTasks = useCallback(async () => {
    try {
      const loaded = await getTasks(db);
      setTasks(loaded);
      setErrorMessage(null);
      void reconcileTaskReminders(loaded, language);
    } catch (error) {
      console.error('Failed to load tasks.', error);
      setErrorMessage(text.tasksLoadError);
    } finally {
      setIsLoading(false);
    }
  }, [db, language, text.tasksLoadError]);

  useEffect(() => {
    let active = true;
    getTasks(db)
      .then((loaded) => {
        if (!active) {
          return;
        }
        setTasks(loaded);
        setErrorMessage(null);
        void reconcileTaskReminders(loaded, language);
      })
      .catch((error: unknown) => {
        console.error('Failed to load tasks.', error);
        if (active) {
          setErrorMessage(text.tasksLoadError);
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
  }, [db, language, text.tasksLoadError]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshPermissionStatus().then((next) => {
          if (next?.status === 'granted') {
            void getTasks(db)
              .then((loaded) => reconcileTaskReminders(loaded, language))
              .catch(() => {});
          }
        });
      }
    });
    return () => {
      subscription.remove();
    };
  }, [db, language, refreshPermissionStatus]);

  useEffect(() => {
    if (syncVersion === 0) {
      return;
    }

    let active = true;
    getTasks(db)
      .then((loaded) => {
        if (active) {
          setTasks(loaded);
          setErrorMessage(null);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to reload synced tasks.', error);
        if (active) {
          setErrorMessage(text.tasksLoadError);
        }
      });

    return () => {
      active = false;
    };
  }, [db, syncVersion, text.tasksLoadError]);

  useFocusEffect(
    useCallback(() => {
      void refreshPermissionStatus();
      void triggerFocusSync();
    }, [refreshPermissionStatus, triggerFocusSync]),
  );

  const activeTasks = useMemo(
    () => sortActiveTasks(tasks.filter((task) => task.completedAt === null)),
    [tasks],
  );
  const completedTasks = useMemo(
    () => sortCompletedTasks(tasks.filter((task) => task.completedAt !== null)),
    [tasks],
  );
  const hasAnyTasks = activeTasks.length > 0 || completedTasks.length > 0;

  const triggerLightHaptic = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  };

  const handleEnableNotifications = async () => {
    if (isEnablingNotifications) {
      return;
    }

    setIsEnablingNotifications(true);
    try {
      const result = await registerForPushNotificationsAsync({
        requestPermission: true,
        forceRefresh: true,
      });
      setNotificationStatus(result.status);
      setCanAskAgain(result.canAskAgain);

      if (result.status === 'granted') {
        await reconcileTaskReminders(tasks, language);
        const connection = await getDriveConnection(db);
        if (connection) {
          void triggerManualSync();
        }
      }
    } catch (error) {
      console.error('Failed to enable notifications on tasks screen.', error);
    } finally {
      setIsEnablingNotifications(false);
    }
  };

  const handleFixAndroidTiming = async () => {
    if (isFixingAndroidTiming) {
      return;
    }

    setIsFixingAndroidTiming(true);
    try {
      if (androidTiming.exactAlarm === 'denied') {
        const result = await requestExactAlarmPermission();
        if (result.status === 'granted') {
          await reconcileTaskReminders(tasks, language);
        }
      } else if (androidTiming.batteryOptimization === 'restricted') {
        await requestDisableBatteryOptimization();
      }
      await refreshPermissionStatus();
    } catch (error) {
      console.error('Failed to configure Android exact-time reminders.', error);
    } finally {
      setIsFixingAndroidTiming(false);
    }
  };

  const openNewTaskModal = () => {
    setEditingTask(null);
    setEditorVisible(true);
  };

  const openEditTaskModal = (task: TaskItem) => {
    setEditingTask(task);
    setEditorVisible(true);
  };

  const handleSaveTask = async (input: TaskInput) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      if (editingTask) {
        await updateTask(db, editingTask.id, input);
      } else {
        const created = await createTask(db, input);
        enqueueNotifyEvents([
          {
            type: 'task_added',
            taskTitle: created.title,
          },
        ]);
      }
      setUndoBanner(null);
      setEditorVisible(false);
      setEditingTask(null);
      triggerLightHaptic();
      await refreshTasks();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to save task.', error);
      setErrorMessage(text.tasksSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      await removeTask(db, taskId);
      setUndoBanner((prev) => (prev?.taskId === taskId ? null : prev));
      setPendingDeleteTask(null);
      setEditorVisible(false);
      setEditingTask(null);
      await refreshTasks();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to delete task.', error);
      setErrorMessage(text.tasksSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleTask = async (task: TaskItem) => {
    setErrorMessage(null);
    try {
      const result = await toggleTaskCompletion(db, task.id);
      if (!result) {
        return;
      }

      if (result.advancedRecurring && result.previousState) {
        setUndoBanner({
          taskId: result.task.id,
          title: result.task.title,
          nextDueAt: result.task.dueAt,
          previousState: result.previousState,
        });
        enqueueNotifyEvents([
          {
            type: 'task_completed',
            taskTitle: result.task.title,
          },
        ]);
      } else {
        setUndoBanner((prev) => (prev?.taskId === result.task.id ? null : prev));
        if (result.task.completedAt) {
          enqueueNotifyEvents([
            {
              type: 'task_completed',
              taskTitle: result.task.title,
            },
          ]);
        }
      }

      triggerLightHaptic();
      await refreshTasks();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to toggle task completion.', error);
      setErrorMessage(text.tasksSaveError);
    }
  };

  const handleUndoRecurringAdvance = async () => {
    if (!undoBanner) {
      return;
    }

    const banner = undoBanner;
    setUndoBanner(null);
    try {
      await restoreTaskRecurrenceState(db, banner.taskId, banner.previousState);
      triggerLightHaptic();
      await refreshTasks();
      void triggerEditSync();
    } catch (error) {
      console.error('Failed to restore recurring task.', error);
      setErrorMessage(text.tasksSaveError);
    }
  };

  const syncStatusLabel =
    syncStatus === 'checking'
      ? text.syncChecking
      : syncStatus === 'disconnected'
        ? text.tasksSyncDisconnected
        : syncStatus === 'syncing'
          ? text.syncInProgress
          : syncStatus === 'synced'
            ? text.tasksSyncCompleted
            : text.tasksSyncFailed;
  const syncStatusColor =
    syncStatus === 'error'
      ? theme.error
      : syncStatus === 'synced'
        ? theme.primary
        : theme.textSecondary;

  const showPermissionBanner =
    notificationStatus !== 'granted' && notificationStatus !== 'unsupported';
  const showOpenSettings = notificationStatus === 'denied' && !canAskAgain;
  const needsExactAlarm =
    Platform.OS === 'android' &&
    notificationStatus === 'granted' &&
    androidTiming.exactAlarm === 'denied';
  const needsBatteryExemption =
    Platform.OS === 'android' &&
    notificationStatus === 'granted' &&
    androidTiming.batteryOptimization === 'restricted';
  const showExactTimingBanner = needsExactAlarm || needsBatteryExemption;
  const exactTimingSubtitle =
    needsExactAlarm && needsBatteryExemption
      ? text.tasksExactBannerBoth
      : needsExactAlarm
        ? text.tasksExactBannerAlarmOnly
        : text.tasksExactBannerBatteryOnly;
  const exactTimingPrimaryLabel = needsExactAlarm
    ? text.notificationsExactAlarmsButton
    : text.notificationsBatteryButton;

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
          <Text style={[styles.title, { color: theme.text }]}>{text.tasksHeroTitle}</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
            {text.tasksHeroSubtitle}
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
          {syncStatus !== 'disconnected' ? (
            <Text style={[styles.syncInfoNote, { color: theme.textMuted }]}>
              {text.tasksSyncBeforeNotifyNote}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={syncStatus === 'checking' || syncStatus === 'syncing'}
            onPress={() =>
              syncStatus === 'disconnected' ? router.push('/settings') : void triggerManualSync()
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

        {showPermissionBanner ? (
          <View
            style={[
              styles.permissionBanner,
              { backgroundColor: theme.backgroundSelected, borderColor: theme.borderStrong },
            ]}>
            <View style={styles.permissionCopy}>
              <Text style={[styles.permissionTitle, { color: theme.primary }]}>
                {text.tasksPermissionBannerTitle}
              </Text>
              <Text style={[styles.permissionSubtitle, { color: theme.textSecondary }]}>
                {text.tasksPermissionBannerSubtitle}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={isEnablingNotifications}
              onPress={() =>
                showOpenSettings ? void Linking.openSettings() : void handleEnableNotifications()
              }
              style={({ pressed }) => [
                styles.permissionButton,
                { backgroundColor: theme.primary },
                isEnablingNotifications && styles.disabled,
                pressed && styles.pressed,
              ]}>
              {isEnablingNotifications ? (
                <ActivityIndicator color={theme.onPrimary} size="small" />
              ) : (
                <Text style={[styles.permissionButtonText, { color: theme.onPrimary }]}>
                  {showOpenSettings
                    ? text.notificationsOpenSettingsButton
                    : text.notificationsEnableButton}
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {showExactTimingBanner ? (
          <View
            style={[
              styles.permissionBanner,
              { backgroundColor: theme.backgroundSelected, borderColor: theme.borderStrong },
            ]}>
            <View style={styles.permissionCopy}>
              <Text style={[styles.permissionTitle, { color: theme.primary }]}>
                {text.tasksExactBannerTitle}
              </Text>
              <Text style={[styles.permissionSubtitle, { color: theme.textSecondary }]}>
                {exactTimingSubtitle}
              </Text>
            </View>
            <View style={styles.bannerActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isFixingAndroidTiming}
                onPress={() => void handleFixAndroidTiming()}
                style={({ pressed }) => [
                  styles.permissionButton,
                  { backgroundColor: theme.primary },
                  isFixingAndroidTiming && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                {isFixingAndroidTiming ? (
                  <ActivityIndicator color={theme.onPrimary} size="small" />
                ) : (
                  <Text style={[styles.permissionButtonText, { color: theme.onPrimary }]}>
                    {exactTimingPrimaryLabel}
                  </Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/settings')}
                style={({ pressed }) => [
                  styles.permissionSecondaryButton,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.permissionButtonText, { color: theme.primary }]}>
                  {text.tasksExactBannerGuideButton}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={openNewTaskModal}
          style={({ pressed }) => [
            styles.newTaskButton,
            { backgroundColor: theme.primary },
            pressed && styles.pressed,
          ]}>
          <SymbolView
            name={{ ios: 'plus', android: 'add', web: 'add' }}
            size={20}
            tintColor={theme.onPrimary}
          />
          <Text style={[styles.newTaskButtonText, { color: theme.onPrimary }]}>
            {text.tasksNewButton}
          </Text>
        </Pressable>

        {undoBanner ? (
          <View
            style={[
              styles.undoBanner,
              { backgroundColor: theme.backgroundSelected, borderColor: theme.primary },
            ]}>
            <View style={styles.undoCopy}>
              <Text numberOfLines={1} style={[styles.undoTitle, { color: theme.text }]}>
                {undoBanner.title}
              </Text>
              <Text style={[styles.undoSubtitle, { color: theme.primary }]}>
                {text.tasksAdvancedMessage}
                {undoBanner.nextDueAt
                  ? `: ${formatTaskDateTime(undoBanner.nextDueAt, language, dateLabels, { includeTime: true })}`
                  : ''}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleUndoRecurringAdvance()}
              style={({ pressed }) => [styles.undoButton, pressed && styles.pressed]}>
              <Text style={[styles.undoButtonText, { color: theme.primary }]}>
                {text.tasksUndoButton}
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.listHeader}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            {text.tasksUpcomingTitle}
          </Text>
          <Text style={[styles.count, { color: theme.textSecondary }]}>
            {activeTasks.length} {text.tasksCountSuffix}
          </Text>
        </View>

        {errorMessage ? (
          <View style={[styles.errorCard, { backgroundColor: theme.errorSurface }]}>
            <Text style={[styles.errorText, { color: theme.error }]}>{errorMessage}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void refreshTasks()}
              style={styles.retryButton}>
              <Text style={[styles.retryText, { color: theme.error }]}>{text.retry}</Text>
            </Pressable>
          </View>
        ) : null}

        {isLoading ? (
          <ActivityIndicator color={theme.primary} style={styles.loading} />
        ) : activeTasks.length ? (
          <View style={styles.tasksList}>
            {activeTasks.map((task) => (
              <TaskCard
                dateLabels={dateLabels}
                key={task.id}
                language={language}
                onEdit={openEditTaskModal}
                onRemove={setPendingDeleteTask}
                onToggle={(target) => void handleToggleTask(target)}
                task={task}
                text={text}
              />
            ))}
          </View>
        ) : (
          <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.backgroundSelected }]}>
              <SymbolView
                name={{ ios: 'checklist', android: 'checklist', web: 'checklist' }}
                size={25}
                tintColor={theme.primary}
              />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {hasAnyTasks ? text.tasksNoUpcomingTitle : text.tasksEmptyTitle}
            </Text>
            <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>
              {hasAnyTasks ? text.tasksNoUpcomingSubtitle : text.tasksEmptySubtitle}
            </Text>
          </View>
        )}

        {completedTasks.length ? (
          <>
            <View style={[styles.completedDivider, { backgroundColor: theme.border }]} />
            <View style={styles.listHeader}>
              <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>
                {text.tasksCompletedTitle}
              </Text>
              <Text style={[styles.count, { color: theme.textMuted }]}>{completedTasks.length}</Text>
            </View>
            <View style={styles.tasksList}>
              {completedTasks.map((task) => (
                <TaskCard
                  dateLabels={dateLabels}
                  key={task.id}
                  language={language}
                  onEdit={openEditTaskModal}
                  onRemove={setPendingDeleteTask}
                  onToggle={(target) => void handleToggleTask(target)}
                  task={task}
                  text={text}
                />
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      <TaskEditorModal
        isSaving={isSaving}
        onClose={() => {
          setEditorVisible(false);
          setEditingTask(null);
        }}
        onDelete={handleDeleteTask}
        onSave={handleSaveTask}
        task={editingTask}
        visible={editorVisible}
      />

      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!isSaving) {
            setPendingDeleteTask(null);
          }
        }}
        transparent
        visible={pendingDeleteTask !== null}>
        <View style={styles.confirmOverlay}>
          <Pressable
            accessibilityLabel={text.taskCancelButton}
            disabled={isSaving}
            onPress={() => {
              if (!isSaving) {
                setPendingDeleteTask(null);
              }
            }}
            style={styles.confirmBackdrop}
          />
          {pendingDeleteTask ? (
            <View
              style={[
                styles.confirmModalCard,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}>
              <Text style={[styles.confirmModalTitle, { color: theme.error }]}>
                {text.taskDeleteConfirmTitle}
              </Text>
              <Text numberOfLines={2} style={[styles.confirmModalTaskName, { color: theme.text }]}>
                {pendingDeleteTask.title}
              </Text>
              <Text style={[styles.confirmModalBody, { color: theme.textSecondary }]}>
                {text.taskDeleteConfirmBody}
              </Text>
              <View style={styles.confirmModalActions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={isSaving}
                  onPress={() => setPendingDeleteTask(null)}
                  style={({ pressed }) => [
                    styles.confirmCancelButton,
                    { backgroundColor: theme.background, borderColor: theme.border },
                    isSaving && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.confirmCancelText, { color: theme.text }]}>
                    {text.taskCancelButton}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={isSaving}
                  onPress={() => void handleDeleteTask(pendingDeleteTask.id)}
                  style={({ pressed }) => [
                    styles.confirmDeleteButton,
                    { backgroundColor: theme.error },
                    isSaving && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  {isSaving ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.confirmDeleteText}>{text.taskDeleteConfirmButton}</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

interface TaskCardProps {
  task: TaskItem;
  language: 'sr' | 'en';
  text: Translation;
  dateLabels: { today: string; tomorrow: string; yesterday: string };
  onToggle: (task: TaskItem) => void;
  onEdit: (task: TaskItem) => void;
  onRemove: (task: TaskItem) => void;
}

function TaskCard({
  task,
  language,
  text,
  dateLabels,
  onToggle,
  onEdit,
  onRemove,
}: TaskCardProps) {
  const theme = useTheme();
  const isCompleted = Boolean(task.completedAt);
  const overdue = isTaskOverdue(task.dueAt, task.completedAt);
  const recurrenceLabel = formatRecurrenceLabel(
    task.recurrenceUnit,
    task.recurrenceInterval,
    language,
  );
  const alertMatchesDue = isSameInstant(task.dueAt, task.remindAt);
  const dueLabel = task.dueAt
    ? formatTaskDateTime(task.dueAt, language, dateLabels, { includeTime: true })
    : '';
  const remindLabel =
    task.remindAt && !alertMatchesDue
      ? formatTaskDateTime(task.remindAt, language, dateLabels, { includeTime: true })
      : '';
  const createdMeta = formatCreatedMeta(task.createdBy, task.createdAt, language, {
    ...dateLabels,
    addedPrefix: text.createdAddedPrefix,
  });

  return (
    <View style={[styles.taskCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Pressable
        accessibilityLabel={task.title}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isCompleted }}
        onPress={() => onToggle(task)}
        style={({ pressed }) => [styles.checkboxHitTarget, pressed && styles.pressed]}>
        <View
          style={[
            styles.checkbox,
            { borderColor: isCompleted ? theme.primary : theme.borderStrong },
            isCompleted && { backgroundColor: theme.primary },
          ]}>
          {isCompleted ? (
            <SymbolView
              name={{ ios: 'checkmark', android: 'check', web: 'check' }}
              size={13}
              tintColor={theme.onPrimary}
            />
          ) : null}
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        onPress={() => onEdit(task)}
        style={({ pressed }) => [styles.taskBody, pressed && styles.pressed]}>
        <Text
          numberOfLines={2}
          style={[
            styles.taskTitle,
            { color: isCompleted ? theme.textMuted : theme.text },
            isCompleted && styles.taskTitleCompleted,
          ]}>
          {task.title}
        </Text>

        {task.notes ? (
          <Text numberOfLines={2} style={[styles.taskNotes, { color: theme.textSecondary }]}>
            {task.notes}
          </Text>
        ) : null}

        {dueLabel || remindLabel || recurrenceLabel ? (
          <View style={styles.metaRow}>
            {dueLabel ? (
              <View
                style={[
                  styles.metaPill,
                  {
                    backgroundColor: overdue ? theme.errorSurface : theme.backgroundSelected,
                  },
                ]}>
                <SymbolView
                  name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }}
                  size={12}
                  tintColor={overdue ? theme.error : theme.primary}
                />
                {alertMatchesDue ? (
                  <SymbolView
                    name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                    size={11}
                    tintColor={overdue ? theme.error : theme.primary}
                  />
                ) : null}
                <Text style={[styles.metaPillText, { color: overdue ? theme.error : theme.primary }]}>
                  {overdue ? `${text.tasksOverdueLabel} · ${dueLabel}` : dueLabel}
                </Text>
              </View>
            ) : null}

            {remindLabel ? (
              <View style={[styles.metaPill, { backgroundColor: theme.background }]}>
                <SymbolView
                  name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                  size={12}
                  tintColor={theme.textSecondary}
                />
                <Text style={[styles.metaPillText, { color: theme.textSecondary }]}>
                  {remindLabel}
                </Text>
              </View>
            ) : null}

            {recurrenceLabel ? (
              <View style={[styles.metaPill, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView
                  name={{ ios: 'repeat', android: 'repeat', web: 'repeat' }}
                  size={12}
                  tintColor={theme.accent}
                />
                <Text style={[styles.metaPillText, { color: theme.accent }]}>
                  {recurrenceLabel}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {createdMeta ? (
          <Text numberOfLines={1} style={[styles.taskCreatedMeta, { color: theme.textMuted }]}>
            {createdMeta}
          </Text>
        ) : null}
      </Pressable>

      <Pressable
        accessibilityLabel={`${text.tasksRemoveAccessibility}: ${task.title}`}
        accessibilityRole="button"
        onPress={() => onRemove(task)}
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
  syncInfoNote: { fontSize: 11, lineHeight: 16 },
  syncAction: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', paddingHorizontal: 2 },
  syncActionText: { fontSize: 12, fontWeight: '700' },
  permissionBanner: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
    gap: 11,
  },
  permissionCopy: { gap: 4 },
  permissionTitle: { fontSize: 14, fontWeight: '700' },
  permissionSubtitle: { fontSize: 13, lineHeight: 18 },
  permissionButton: {
    alignSelf: 'flex-start',
    minHeight: 40,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionButtonText: { fontSize: 13, fontWeight: '700' },
  bannerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  permissionSecondaryButton: {
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newTaskButton: {
    minHeight: 50,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 22,
  },
  newTaskButtonText: { fontSize: 15, fontWeight: '700' },
  undoBanner: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  undoCopy: { flex: 1, gap: 2 },
  undoTitle: { fontSize: 13, fontWeight: '700' },
  undoSubtitle: { fontSize: 12, fontWeight: '600' },
  undoButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 8 },
  undoButtonText: { fontSize: 13, fontWeight: '800' },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  count: { fontSize: 13, fontWeight: '600' },
  tasksList: { gap: 10 },
  taskCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 18,
    paddingRight: 6,
  },
  checkboxHitTarget: {
    paddingLeft: 14,
    paddingRight: 10,
    paddingTop: 18,
    paddingBottom: 18,
  },
  checkbox: {
    width: 23,
    height: 23,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskBody: {
    flex: 1,
    paddingVertical: 14,
    gap: 5,
  },
  taskTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  taskTitleCompleted: { textDecorationLine: 'line-through' },
  taskNotes: { fontSize: 13, lineHeight: 18 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 3 },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  metaPillText: { fontSize: 11, fontWeight: '700' },
  taskCreatedMeta: { fontSize: 12, lineHeight: 16, marginTop: 2 },
  removeButton: {
    width: 40,
    height: 46,
    marginTop: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  completedDivider: { height: 1, marginTop: 27, marginBottom: 20 },
  confirmOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  confirmBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  confirmModalCard: {
    width: '100%',
    maxWidth: 380,
    borderWidth: 1,
    borderRadius: 22,
    padding: 20,
    gap: 10,
  },
  confirmModalTitle: { fontSize: 17, fontWeight: '700' },
  confirmModalTaskName: { fontSize: 15, fontWeight: '700', lineHeight: 21 },
  confirmModalBody: { fontSize: 13, lineHeight: 19 },
  confirmModalActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  confirmCancelButton: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: { fontSize: 14, fontWeight: '600' },
  confirmDeleteButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDeleteText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
