import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator,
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

import {
  SchedulePickerSheet,
  type SchedulePickerResult,
} from '@/components/schedule-picker-sheet';
import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import type { TaskInput, TaskItem } from '@/storage/database';
import { formatCreatedMeta } from '@/utils/author';
import {
  computeAlertTimestamp,
  inferAlertPreset,
  type AlertPreset,
} from '@/utils/task-schedule';
import {
  clampRecurrenceInterval,
  formatRecurrenceLabel,
  formatTaskDateTime,
  type RecurrenceUnit,
} from '@/utils/tasks';

type ActiveSheet = 'due' | 'alertOptions' | 'alertCustom' | null;

interface TaskEditorModalProps {
  visible: boolean;
  task: TaskItem | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (input: TaskInput) => Promise<void>;
  onDelete?: (taskId: string) => Promise<void>;
}

export function TaskEditorModal({
  visible,
  task,
  isSaving,
  onClose,
  onSave,
  onDelete,
}: TaskEditorModalProps) {
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);

  const handleCloseModal = () => {
    setActiveSheet(null);
    onClose();
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={() => {
        if (activeSheet !== null) {
          setActiveSheet(null);
        } else {
          handleCloseModal();
        }
      }}
      presentationStyle="pageSheet"
      visible={visible}>
      {visible ? (
        <TaskEditorForm
          activeSheet={activeSheet}
          isSaving={isSaving}
          key={task?.id ?? 'new'}
          onClose={handleCloseModal}
          onDelete={onDelete}
          onSave={onSave}
          setActiveSheet={setActiveSheet}
          task={task}
        />
      ) : null}
    </Modal>
  );
}

function TaskEditorForm({
  task,
  isSaving,
  activeSheet,
  setActiveSheet,
  onClose,
  onSave,
  onDelete,
}: Omit<TaskEditorModalProps, 'visible'> & {
  activeSheet: ActiveSheet;
  setActiveSheet: (sheet: ActiveSheet) => void;
}) {
  const theme = useTheme();
  const { language, text } = useAppPreferences();

  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [dueAt, setDueAt] = useState<string | null>(task?.dueAt ?? null);
  const [remindAt, setRemindAt] = useState<string | null>(task?.remindAt ?? null);
  const [alertPreset, setAlertPreset] = useState<AlertPreset>(() =>
    inferAlertPreset(task?.dueAt ?? null, task?.remindAt ?? null),
  );
  const [recurrenceUnit, setRecurrenceUnit] = useState<RecurrenceUnit | null>(
    task?.recurrenceUnit ?? null,
  );
  const [recurrenceInterval, setRecurrenceInterval] = useState<number | null>(() =>
    task?.recurrenceUnit && task.recurrenceInterval
      ? clampRecurrenceInterval(task.recurrenceInterval)
      : null,
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const dateLabels = {
    today: text.tasksDateToday,
    tomorrow: text.tasksDateTomorrow,
    yesterday: text.tasksDateYesterday,
  };

  const recurrenceSummary = formatRecurrenceLabel(recurrenceUnit, recurrenceInterval, language);
  const dueSummary = dueAt
    ? formatTaskDateTime(dueAt, language, dateLabels, { includeTime: true })
    : '';
  const customRemindSummary = remindAt
    ? formatTaskDateTime(remindAt, language, dateLabels, { includeTime: true })
    : '';

  const alertSummary =
    alertPreset === 'at_due'
      ? text.taskAlertAtDue
      : alertPreset === '15m_before'
        ? text.taskAlert15MinBefore
        : alertPreset === '1h_before'
          ? text.taskAlert1HourBefore
          : alertPreset === 'day_before_9am'
            ? text.taskAlertDayBefore9Am
            : alertPreset === '1d_before'
              ? text.taskAlert1DayBefore
              : alertPreset === 'custom' && customRemindSummary
                ? customRemindSummary
                : text.taskAlertNone;

  const handleClearDue = () => {
    setDueAt(null);
    setRecurrenceUnit(null);
    setRecurrenceInterval(null);
    if (alertPreset !== 'custom' && alertPreset !== 'none') {
      setRemindAt(null);
      setAlertPreset('none');
    }
  };

  const handleClearAlert = () => {
    setRemindAt(null);
    setAlertPreset('none');
  };

  const handleDueConfirm = (result: SchedulePickerResult) => {
    const hadDue = dueAt !== null;
    setDueAt(result.dateTimeIso);
    setRecurrenceUnit(result.recurrenceUnit);
    setRecurrenceInterval(result.recurrenceInterval);

    if (!hadDue && alertPreset === 'none') {
      setAlertPreset('at_due');
      setRemindAt(result.dateTimeIso);
    } else if (alertPreset !== 'custom' && alertPreset !== 'none') {
      setRemindAt(computeAlertTimestamp(result.dateTimeIso, alertPreset));
    }

    setActiveSheet(null);
  };

  const handleSelectAlertOption = (preset: AlertPreset) => {
    if (preset === 'none') {
      setAlertPreset('none');
      setRemindAt(null);
      setActiveSheet(null);
      return;
    }

    if (preset === 'custom') {
      setActiveSheet('alertCustom');
      return;
    }

    if (dueAt) {
      setAlertPreset(preset);
      setRemindAt(computeAlertTimestamp(dueAt, preset));
      setActiveSheet(null);
    }
  };

  const handleAlertCustomConfirm = (result: SchedulePickerResult) => {
    setRemindAt(result.dateTimeIso);
    setAlertPreset(inferAlertPreset(dueAt, result.dateTimeIso));
    setActiveSheet(null);
  };

  const handleSubmit = async () => {
    if (isSaving) {
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setValidationError(text.taskTitleRequiredError);
      return;
    }

    setValidationError(null);
    await onSave({
      title: trimmedTitle,
      notes: notes.trim() || null,
      dueAt,
      remindAt,
      recurrenceUnit,
      recurrenceInterval,
    });
  };

  const createdMeta = task
    ? formatCreatedMeta(task.createdBy, task.createdAt, language, {
        today: text.tasksDateToday,
        tomorrow: text.tasksDateTomorrow,
        yesterday: text.tasksDateYesterday,
        addedPrefix: text.createdAddedPrefix,
      })
    : '';

  const alertOptions: { preset: AlertPreset; label: string }[] = dueAt
    ? [
        { preset: 'at_due', label: text.taskAlertAtDue },
        { preset: '15m_before', label: text.taskAlert15MinBefore },
        { preset: '1h_before', label: text.taskAlert1HourBefore },
        { preset: 'day_before_9am', label: text.taskAlertDayBefore9Am },
        { preset: '1d_before', label: text.taskAlert1DayBefore },
        { preset: 'custom', label: text.taskAlertCustom },
        { preset: 'none', label: text.taskAlertNone },
      ]
    : [
        { preset: 'custom', label: text.taskAlertCustom },
        { preset: 'none', label: text.taskAlertNone },
      ];

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.background }]}
      edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            disabled={isSaving}
            onPress={onClose}
            style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
            <Text style={[styles.headerCancelText, { color: theme.textSecondary }]}>
              {text.taskCancelButton}
            </Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            {task ? text.taskEditorEditTitle : text.taskEditorNewTitle}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={isSaving}
            onPress={() => void handleSubmit()}
            style={({ pressed }) => [
              styles.headerSaveButton,
              { backgroundColor: theme.primary },
              isSaving && styles.disabled,
              pressed && styles.pressed,
            ]}>
            {isSaving ? (
              <ActivityIndicator color={theme.onPrimary} size="small" />
            ) : (
              <Text style={[styles.headerSaveText, { color: theme.onPrimary }]}>
                {text.taskSaveButton}
              </Text>
            )}
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {createdMeta ? (
            <Text style={[styles.createdMetaText, { color: theme.textMuted }]}>{createdMeta}</Text>
          ) : null}

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.text }]}>{text.taskTitleLabel}</Text>
            <TextInput
              accessibilityLabel={text.taskTitleLabel}
              autoFocus={!task}
              maxLength={120}
              onChangeText={(value) => {
                setTitle(value);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              placeholder={text.taskTitlePlaceholder}
              placeholderTextColor={theme.textMuted}
              returnKeyType="next"
              style={[
                styles.input,
                {
                  backgroundColor: theme.background,
                  borderColor: validationError ? theme.error : theme.border,
                  color: theme.text,
                },
              ]}
              value={title}
            />
            {validationError ? (
              <Text style={[styles.errorText, { color: theme.error }]}>{validationError}</Text>
            ) : null}

            <Text style={[styles.label, styles.notesLabel, { color: theme.text }]}>
              {text.taskNotesLabel}
            </Text>
            <TextInput
              accessibilityLabel={text.taskNotesLabel}
              maxLength={400}
              multiline
              numberOfLines={3}
              onChangeText={setNotes}
              placeholder={text.taskNotesPlaceholder}
              placeholderTextColor={theme.textMuted}
              style={[
                styles.notesInput,
                { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
              ]}
              textAlignVertical="top"
              value={notes}
            />
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setActiveSheet('due')}
              style={({ pressed }) => [styles.scheduleRow, pressed && styles.pressed]}>
              <SymbolView
                name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }}
                size={20}
                tintColor={dueAt ? theme.primary : theme.textSecondary}
              />
              <View style={styles.scheduleRowCopy}>
                <Text
                  style={[
                    styles.scheduleRowTitle,
                    { color: dueAt ? theme.primary : theme.textSecondary },
                  ]}>
                  {dueAt ? dueSummary : text.taskAddDateTime}
                </Text>
                {recurrenceSummary ? (
                  <View style={styles.repeatInlineBadge}>
                    <SymbolView
                      name={{ ios: 'repeat', android: 'repeat', web: 'repeat' }}
                      size={13}
                      tintColor={theme.accent}
                    />
                    <Text style={[styles.repeatInlineText, { color: theme.accent }]}>
                      {recurrenceSummary}
                    </Text>
                  </View>
                ) : null}
              </View>
              {dueAt ? (
                <Pressable
                  accessibilityLabel={text.taskClearAccessibility}
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={handleClearDue}
                  style={styles.clearIconButton}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={16}
                    tintColor={theme.textMuted}
                  />
                </Pressable>
              ) : null}
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: theme.border }]} />

            <Pressable
              accessibilityRole="button"
              onPress={() => setActiveSheet('alertOptions')}
              style={({ pressed }) => [styles.scheduleRow, pressed && styles.pressed]}>
              <SymbolView
                name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                size={20}
                tintColor={remindAt ? theme.primary : theme.textSecondary}
              />
              <View style={styles.scheduleRowCopy}>
                <Text style={[styles.scheduleRowCaption, { color: theme.textMuted }]}>
                  {text.taskAlertLabel}
                </Text>
                <Text
                  style={[
                    styles.scheduleRowTitle,
                    { color: remindAt ? theme.text : theme.textSecondary },
                  ]}>
                  {alertSummary}
                </Text>
              </View>
              {remindAt ? (
                <Pressable
                  accessibilityLabel={text.taskClearAccessibility}
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={handleClearAlert}
                  style={styles.clearIconButton}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={16}
                    tintColor={theme.textMuted}
                  />
                </Pressable>
              ) : (
                <SymbolView
                  name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                  size={16}
                  tintColor={theme.textMuted}
                />
              )}
            </Pressable>

            {remindAt ? (
              <View style={[styles.noteBox, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView
                  name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                  size={15}
                  tintColor={theme.primary}
                />
                <Text style={[styles.noteText, { color: theme.textSecondary }]}>
                  {text.taskReminderSyncNote}
                </Text>
              </View>
            ) : null}

            {recurrenceUnit ? (
              <View style={[styles.noteBox, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView
                  name={{ ios: 'repeat', android: 'repeat', web: 'repeat' }}
                  size={15}
                  tintColor={theme.primary}
                />
                <Text style={[styles.noteText, { color: theme.textSecondary }]}>
                  {text.taskRecurrenceDueNote}
                </Text>
              </View>
            ) : null}
          </View>

          {task && onDelete ? (
            confirmingDelete ? (
              <View
                style={[
                  styles.confirmCard,
                  { backgroundColor: theme.errorSurface, borderColor: theme.error },
                ]}>
                <Text style={[styles.confirmTitle, { color: theme.error }]}>
                  {text.taskDeleteConfirmTitle}
                </Text>
                <Text style={[styles.confirmBody, { color: theme.text }]}>
                  {text.taskDeleteConfirmBody}
                </Text>
                <View style={styles.confirmActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSaving}
                    onPress={() => setConfirmingDelete(false)}
                    style={({ pressed }) => [
                      styles.confirmCancelButton,
                      { backgroundColor: theme.surface, borderColor: theme.border },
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
                    onPress={() => void onDelete(task.id)}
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
            ) : (
              <Pressable
                accessibilityRole="button"
                disabled={isSaving}
                onPress={() => setConfirmingDelete(true)}
                style={({ pressed }) => [
                  styles.deleteButton,
                  { backgroundColor: theme.errorSurface, borderColor: theme.errorSurface },
                  isSaving && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.deleteButtonText, { color: theme.error }]}>
                  {text.taskDeleteButton}
                </Text>
              </Pressable>
            )
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <SchedulePickerSheet
        initialIso={dueAt}
        initialRecurrenceInterval={recurrenceInterval}
        initialRecurrenceUnit={recurrenceUnit}
        mode="due"
        onCancel={() => setActiveSheet(null)}
        onConfirm={handleDueConfirm}
        visible={activeSheet === 'due'}
      />

      <SchedulePickerSheet
        initialIso={remindAt ?? dueAt}
        mode="alert"
        onCancel={() => setActiveSheet(null)}
        onConfirm={handleAlertCustomConfirm}
        visible={activeSheet === 'alertCustom'}
      />

      {activeSheet === 'alertOptions' ? (
        <View style={styles.alertOverlay}>
          <Pressable
            accessibilityLabel={text.taskCancelButton}
            onPress={() => setActiveSheet(null)}
            style={styles.alertBackdrop}
          />
          <View
            style={[
              styles.alertSheet,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}>
            <View style={[styles.alertHeader, { borderBottomColor: theme.border }]}>
              <Text style={[styles.alertTitle, { color: theme.text }]}>
                {text.taskAlertLabel}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setActiveSheet(null)}
                style={({ pressed }) => [styles.alertCloseBtn, pressed && styles.pressed]}>
                <Text style={[styles.alertCloseText, { color: theme.textSecondary }]}>
                  {text.taskCancelButton}
                </Text>
              </Pressable>
            </View>
            <ScrollView bounces={false} style={styles.alertList}>
              {alertOptions.map((option) => {
                const selected = alertPreset === option.preset;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    key={option.preset}
                    onPress={() => handleSelectAlertOption(option.preset)}
                    style={({ pressed }) => [
                      styles.alertOptionRow,
                      { borderBottomColor: theme.border },
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.alertOptionText,
                        {
                          color: selected ? theme.primary : theme.text,
                          fontWeight: selected ? '700' : '500',
                        },
                      ]}>
                      {option.label}
                    </Text>
                    {selected ? (
                      <SymbolView
                        name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                        size={17}
                        tintColor={theme.primary}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 4 },
  headerCancelText: { fontSize: 15, fontWeight: '600' },
  headerTitle: { fontSize: 16, fontWeight: '700' },
  headerSaveButton: {
    minWidth: 84,
    minHeight: 38,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSaveText: { fontSize: 14, fontWeight: '700' },
  content: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 42,
    gap: 14,
  },
  createdMetaText: { fontSize: 12, fontWeight: '600', paddingHorizontal: 4 },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  label: { fontSize: 14, fontWeight: '700' },
  notesLabel: { marginTop: 4 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    fontSize: 16,
  },
  notesInput: {
    minHeight: 82,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 15,
    lineHeight: 21,
  },
  errorText: { fontSize: 12, fontWeight: '600' },
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingVertical: 2,
  },
  scheduleRowCopy: { flex: 1, gap: 3 },
  scheduleRowCaption: { fontSize: 12, fontWeight: '600' },
  scheduleRowTitle: { fontSize: 15, fontWeight: '600' },
  repeatInlineBadge: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  repeatInlineText: { fontSize: 12, fontWeight: '600' },
  clearIconButton: { padding: 4 },
  rowDivider: { height: 1, marginVertical: 2 },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    borderRadius: 14,
    padding: 12,
  },
  noteText: { flex: 1, fontSize: 12, lineHeight: 18 },
  deleteButton: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  deleteButtonText: { fontSize: 15, fontWeight: '700' },
  confirmCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 10,
    marginTop: 4,
  },
  confirmTitle: { fontSize: 15, fontWeight: '700' },
  confirmBody: { fontSize: 13, lineHeight: 19 },
  confirmActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  confirmCancelButton: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: { fontSize: 14, fontWeight: '600' },
  confirmDeleteButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  confirmDeleteText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  alertOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  alertBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  alertSheet: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '80%',
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
  },
  alertHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  alertTitle: { fontSize: 16, fontWeight: '700' },
  alertCloseBtn: { paddingVertical: 2, paddingHorizontal: 4 },
  alertCloseText: { fontSize: 14, fontWeight: '600' },
  alertList: { paddingHorizontal: 6 },
  alertOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  alertOptionText: { fontSize: 15 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.72 },
});
