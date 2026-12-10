import {
  DateTimePicker,
  type DateTimePickerChangeEvent,
} from '@expo/ui/community/datetime-picker';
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
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import type { TaskInput, TaskItem } from '@/storage/database';
import { formatCreatedMeta } from '@/utils/author';
import {
  MAX_RECURRENCE_INTERVAL,
  MIN_RECURRENCE_INTERVAL,
  clampRecurrenceInterval,
  formatRecurrenceLabel,
  formatTaskDateTime,
  type RecurrenceUnit,
} from '@/utils/tasks';

type ActivePicker = 'dueDate' | 'dueTime' | 'remindDate' | 'remindTime' | null;
type RecurrencePreset = 'none' | 'weekly' | 'monthly' | 'quarterly' | 'custom';

interface TaskEditorModalProps {
  visible: boolean;
  task: TaskItem | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (input: TaskInput) => Promise<void>;
  onDelete?: (taskId: string) => Promise<void>;
}

function defaultDueAtIso(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0, 0, 0).toISOString();
}

function presetForTask(task: TaskItem | null): {
  preset: RecurrencePreset;
  unit: RecurrenceUnit;
  interval: number;
} {
  if (!task?.recurrenceUnit || !task.recurrenceInterval) {
    return { preset: 'none', unit: 'week', interval: 1 };
  }
  const interval = clampRecurrenceInterval(task.recurrenceInterval);
  if (task.recurrenceUnit === 'week' && interval === 1) {
    return { preset: 'weekly', unit: 'week', interval: 1 };
  }
  if (task.recurrenceUnit === 'month' && interval === 1) {
    return { preset: 'monthly', unit: 'month', interval: 1 };
  }
  if (task.recurrenceUnit === 'month' && interval === 3) {
    return { preset: 'quarterly', unit: 'month', interval: 3 };
  }
  return { preset: 'custom', unit: task.recurrenceUnit, interval };
}

function mergeDatePart(baseIso: string | null, selected: Date, fallbackHour: number): string {
  const base = baseIso && Number.isFinite(Date.parse(baseIso)) ? new Date(baseIso) : null;
  return new Date(
    selected.getFullYear(),
    selected.getMonth(),
    selected.getDate(),
    base ? base.getHours() : fallbackHour,
    base ? base.getMinutes() : 0,
    0,
    0,
  ).toISOString();
}

function mergeTimePart(baseIso: string | null, selected: Date, fallbackIso: string | null): string {
  const fallback =
    baseIso && Number.isFinite(Date.parse(baseIso))
      ? new Date(baseIso)
      : fallbackIso && Number.isFinite(Date.parse(fallbackIso))
        ? new Date(fallbackIso)
        : new Date();
  return new Date(
    fallback.getFullYear(),
    fallback.getMonth(),
    fallback.getDate(),
    selected.getHours(),
    selected.getMinutes(),
    0,
    0,
  ).toISOString();
}

export function TaskEditorModal({
  visible,
  task,
  isSaving,
  onClose,
  onSave,
  onDelete,
}: TaskEditorModalProps) {
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}>
      {visible ? (
        <TaskEditorForm
          isSaving={isSaving}
          key={task?.id ?? 'new'}
          onClose={onClose}
          onDelete={onDelete}
          onSave={onSave}
          task={task}
        />
      ) : null}
    </Modal>
  );
}

function TaskEditorForm({
  task,
  isSaving,
  onClose,
  onSave,
  onDelete,
}: Omit<TaskEditorModalProps, 'visible'>) {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const { language, text } = useAppPreferences();
  const initialRecurrence = presetForTask(task);

  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [dueAt, setDueAt] = useState<string | null>(task?.dueAt ?? null);
  const [remindAt, setRemindAt] = useState<string | null>(task?.remindAt ?? null);
  const [recurrencePreset, setRecurrencePreset] = useState<RecurrencePreset>(
    initialRecurrence.preset,
  );
  const [customUnit, setCustomUnit] = useState<RecurrenceUnit>(initialRecurrence.unit);
  const [customInterval, setCustomInterval] = useState(initialRecurrence.interval);
  const [activePicker, setActivePicker] = useState<ActivePicker>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const dateLabels = {
    today: text.tasksDateToday,
    tomorrow: text.tasksDateTomorrow,
    yesterday: text.tasksDateYesterday,
  };

  const resolvedRecurrence: { unit: RecurrenceUnit | null; interval: number | null } =
    recurrencePreset === 'weekly'
      ? { unit: 'week', interval: 1 }
      : recurrencePreset === 'monthly'
        ? { unit: 'month', interval: 1 }
        : recurrencePreset === 'quarterly'
          ? { unit: 'month', interval: 3 }
          : recurrencePreset === 'custom'
            ? { unit: customUnit, interval: customInterval }
            : { unit: null, interval: null };

  const selectRecurrencePreset = (preset: RecurrencePreset) => {
    setRecurrencePreset(preset);
    if (preset === 'custom' && customInterval === 1) {
      setCustomInterval(2);
    }
    if (preset !== 'none' && !dueAt) {
      setDueAt(defaultDueAtIso());
    }
  };

  const applyDueTodayPreset = () => {
    setDueAt(defaultDueAtIso());
  };

  const applyDueTomorrowPreset = () => {
    const now = new Date();
    setDueAt(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 18, 0, 0, 0).toISOString());
  };

  const applyReminderAtDuePreset = () => {
    const targetDue = dueAt ?? defaultDueAtIso();
    if (!dueAt) {
      setDueAt(targetDue);
    }
    setRemindAt(targetDue);
  };

  const applyReminderHourBeforePreset = () => {
    const targetDue = dueAt ?? defaultDueAtIso();
    if (!dueAt) {
      setDueAt(targetDue);
    }
    const ms = Date.parse(targetDue);
    setRemindAt(new Date(ms - 60 * 60 * 1000).toISOString());
  };

  const applyReminderTomorrowMorningPreset = () => {
    const now = new Date();
    setRemindAt(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0).toISOString(),
    );
  };

  const getPickerValue = (): Date => {
    if (activePicker === 'dueDate' || activePicker === 'dueTime') {
      if (dueAt && Number.isFinite(Date.parse(dueAt))) {
        return new Date(dueAt);
      }
      return new Date(defaultDueAtIso());
    }
    if (remindAt && Number.isFinite(Date.parse(remindAt))) {
      return new Date(remindAt);
    }
    if (dueAt && Number.isFinite(Date.parse(dueAt))) {
      return new Date(dueAt);
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0);
  };

  const handlePickerValueChange = (_event: DateTimePickerChangeEvent, selectedDate: Date) => {
    const currentPicker = activePicker;
    if (Platform.OS === 'android') {
      setActivePicker(null);
    }
    if (currentPicker === 'dueDate') {
      setDueAt((prev) => mergeDatePart(prev, selectedDate, 18));
    } else if (currentPicker === 'dueTime') {
      setDueAt((prev) => mergeTimePart(prev, selectedDate, null));
    } else if (currentPicker === 'remindDate') {
      setRemindAt((prev) => mergeDatePart(prev, selectedDate, 9));
    } else if (currentPicker === 'remindTime') {
      setRemindAt((prev) => mergeTimePart(prev, selectedDate, dueAt));
    }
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
      recurrenceUnit: resolvedRecurrence.unit,
      recurrenceInterval: resolvedRecurrence.interval,
    });
  };

  const recurrenceSummary = formatRecurrenceLabel(
    resolvedRecurrence.unit,
    resolvedRecurrence.interval,
    language,
  );
  const createdMeta = task
    ? formatCreatedMeta(task.createdBy, task.createdAt, language, {
        today: text.tasksDateToday,
        tomorrow: text.tasksDateTomorrow,
        yesterday: text.tasksDateYesterday,
        addedPrefix: text.createdAddedPrefix,
      })
    : '';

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
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.label, { color: theme.text }]}>{text.taskDueDateLabel}</Text>
              {dueAt ? (
                <Pressable onPress={() => setDueAt(null)} style={styles.clearLink}>
                  <Text style={[styles.clearLinkText, { color: theme.accent }]}>
                    {text.taskDueClearButton}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {dueAt ? (
              <Text style={[styles.selectedValue, { color: theme.primary }]}>
                {formatTaskDateTime(dueAt, language, dateLabels, { includeTime: true })}
              </Text>
            ) : (
              <Text style={[styles.emptyValue, { color: theme.textMuted }]}>
                {text.taskDueClearButton}
              </Text>
            )}

            <View style={styles.chipRow}>
              <ChoiceChip
                label={text.taskDueTodayPreset}
                selected={false}
                onPress={applyDueTodayPreset}
              />
              <ChoiceChip
                label={text.taskDueTomorrowPreset}
                selected={false}
                onPress={applyDueTomorrowPreset}
              />
              {Platform.OS !== 'web' ? (
                <>
                  <ChoiceChip
                    label={text.taskPickDateButton}
                    selected={activePicker === 'dueDate'}
                    onPress={() => setActivePicker('dueDate')}
                  />
                  <ChoiceChip
                    label={text.taskPickTimeButton}
                    selected={activePicker === 'dueTime'}
                    onPress={() => setActivePicker('dueTime')}
                  />
                </>
              ) : null}
            </View>
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.label, { color: theme.text }]}>{text.taskReminderLabel}</Text>
              {remindAt ? (
                <Pressable onPress={() => setRemindAt(null)} style={styles.clearLink}>
                  <Text style={[styles.clearLinkText, { color: theme.accent }]}>
                    {text.taskReminderOffPreset}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {remindAt ? (
              <Text style={[styles.selectedValue, { color: theme.primary }]}>
                {formatTaskDateTime(remindAt, language, dateLabels, { includeTime: true })}
              </Text>
            ) : (
              <Text style={[styles.emptyValue, { color: theme.textMuted }]}>
                {text.taskReminderOffPreset}
              </Text>
            )}

            <View style={styles.chipRow}>
              <ChoiceChip
                label={text.taskReminderOffPreset}
                selected={!remindAt}
                onPress={() => setRemindAt(null)}
              />
              <ChoiceChip
                label={text.taskReminderAtDuePreset}
                selected={false}
                onPress={applyReminderAtDuePreset}
              />
              <ChoiceChip
                label={text.taskReminderHourBeforePreset}
                selected={false}
                onPress={applyReminderHourBeforePreset}
              />
              <ChoiceChip
                label={text.taskReminderTomorrowMorningPreset}
                selected={false}
                onPress={applyReminderTomorrowMorningPreset}
              />
              {Platform.OS !== 'web' ? (
                <>
                  <ChoiceChip
                    label={text.taskPickDateButton}
                    selected={activePicker === 'remindDate'}
                    onPress={() => setActivePicker('remindDate')}
                  />
                  <ChoiceChip
                    label={text.taskPickTimeButton}
                    selected={activePicker === 'remindTime'}
                    onPress={() => setActivePicker('remindTime')}
                  />
                </>
              ) : null}
            </View>

            {remindAt ? (
              <View style={[styles.noteBox, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView
                  name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                  size={16}
                  tintColor={theme.primary}
                />
                <Text style={[styles.noteText, { color: theme.textSecondary }]}>
                  {text.taskReminderSyncNote}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.label, { color: theme.text }]}>
                {text.taskRecurrenceLabel}
              </Text>
              {recurrenceSummary ? (
                <Text style={[styles.recurrenceBadgeText, { color: theme.primary }]}>
                  {recurrenceSummary}
                </Text>
              ) : null}
            </View>

            <View style={styles.chipRow}>
              <ChoiceChip
                label={text.taskRecurrenceOneTime}
                selected={recurrencePreset === 'none'}
                onPress={() => selectRecurrencePreset('none')}
              />
              <ChoiceChip
                label={text.taskRecurrenceWeekly}
                selected={recurrencePreset === 'weekly'}
                onPress={() => selectRecurrencePreset('weekly')}
              />
              <ChoiceChip
                label={text.taskRecurrenceMonthly}
                selected={recurrencePreset === 'monthly'}
                onPress={() => selectRecurrencePreset('monthly')}
              />
              <ChoiceChip
                label={text.taskRecurrenceEveryThreeMonths}
                selected={recurrencePreset === 'quarterly'}
                onPress={() => selectRecurrencePreset('quarterly')}
              />
              <ChoiceChip
                label={text.taskRecurrenceCustom}
                selected={recurrencePreset === 'custom'}
                onPress={() => selectRecurrencePreset('custom')}
              />
            </View>

            {recurrencePreset === 'custom' ? (
              <View style={[styles.customRecurrenceBox, { borderColor: theme.border }]}>
                <Text style={[styles.customPrefix, { color: theme.textSecondary }]}>
                  {text.taskRecurrenceEveryPrefix}
                </Text>
                <View style={styles.stepper}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={customInterval <= MIN_RECURRENCE_INTERVAL}
                    onPress={() =>
                      setCustomInterval((prev) => clampRecurrenceInterval(prev - 1))
                    }
                    style={[
                      styles.stepperButton,
                      { backgroundColor: theme.background, borderColor: theme.border },
                      customInterval <= MIN_RECURRENCE_INTERVAL && styles.disabled,
                    ]}>
                    <Text style={[styles.stepperText, { color: theme.text }]}>−</Text>
                  </Pressable>
                  <Text style={[styles.stepperValue, { color: theme.text }]}>
                    {customInterval}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={customInterval >= MAX_RECURRENCE_INTERVAL}
                    onPress={() =>
                      setCustomInterval((prev) => clampRecurrenceInterval(prev + 1))
                    }
                    style={[
                      styles.stepperButton,
                      { backgroundColor: theme.background, borderColor: theme.border },
                      customInterval >= MAX_RECURRENCE_INTERVAL && styles.disabled,
                    ]}>
                    <Text style={[styles.stepperText, { color: theme.text }]}>+</Text>
                  </Pressable>
                </View>
                <View style={styles.unitToggle}>
                  <ChoiceChip
                    label={text.taskRecurrenceWeeksUnit}
                    selected={customUnit === 'week'}
                    onPress={() => setCustomUnit('week')}
                  />
                  <ChoiceChip
                    label={text.taskRecurrenceMonthsUnit}
                    selected={customUnit === 'month'}
                    onPress={() => setCustomUnit('month')}
                  />
                </View>
              </View>
            ) : null}

            {recurrencePreset !== 'none' ? (
              <View style={[styles.noteBox, { backgroundColor: theme.backgroundSelected }]}>
                <SymbolView
                  name={{ ios: 'repeat', android: 'repeat', web: 'repeat' }}
                  size={16}
                  tintColor={theme.primary}
                />
                <Text style={[styles.noteText, { color: theme.textSecondary }]}>
                  {text.taskRecurrenceDueNote}
                </Text>
              </View>
            ) : null}
          </View>

          {Platform.OS === 'ios' && activePicker ? (
            <View
              style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.label, { color: theme.text }]}>
                  {activePicker === 'dueTime' || activePicker === 'remindTime'
                    ? text.taskDueTimeLabel
                    : text.taskDueDateLabel}
                </Text>
                <Pressable onPress={() => setActivePicker(null)} style={styles.clearLink}>
                  <Text style={[styles.clearLinkText, { color: theme.primary }]}>
                    {text.taskDoneButton}
                  </Text>
                </Pressable>
              </View>
              <DateTimePicker
                accentColor={theme.primary}
                display="inline"
                locale={language === 'sr' ? 'sr-Latn-RS' : 'en-US'}
                mode={
                  activePicker === 'dueTime' || activePicker === 'remindTime' ? 'time' : 'date'
                }
                onValueChange={handlePickerValueChange}
                themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
                value={getPickerValue()}
              />
            </View>
          ) : null}

          {task && onDelete ? (
            <Pressable
              accessibilityRole="button"
              disabled={isSaving}
              onPress={() => void onDelete(task.id)}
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
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {Platform.OS === 'android' && activePicker ? (
        <DateTimePicker
          accentColor={theme.primary}
          is24Hour
          mode={activePicker === 'dueTime' || activePicker === 'remindTime' ? 'time' : 'date'}
          negativeButton={{ label: text.taskCancelButton }}
          onDismiss={() => setActivePicker(null)}
          onValueChange={handlePickerValueChange}
          positiveButton={{ label: text.taskDoneButton }}
          presentation="dialog"
          themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
          value={getPickerValue()}
        />
      ) : null}
    </SafeAreaView>
  );
}

function ChoiceChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? theme.backgroundSelected : theme.background,
          borderColor: selected ? theme.primary : theme.border,
        },
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.chipText, { color: selected ? theme.primary : theme.textSecondary }]}>
        {label}
      </Text>
    </Pressable>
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
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  clearLink: { paddingVertical: 2, paddingHorizontal: 4 },
  clearLinkText: { fontSize: 13, fontWeight: '700' },
  selectedValue: { fontSize: 15, fontWeight: '600' },
  emptyValue: { fontSize: 14 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 36,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  recurrenceBadgeText: { fontSize: 13, fontWeight: '700' },
  customRecurrenceBox: {
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 4,
    gap: 10,
  },
  customPrefix: { fontSize: 13, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepperButton: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: { fontSize: 18, fontWeight: '700' },
  stepperValue: { minWidth: 28, textAlign: 'center', fontSize: 17, fontWeight: '700' },
  unitToggle: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 13,
    padding: 11,
    marginTop: 2,
  },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17 },
  createdMetaText: { fontSize: 12, lineHeight: 16, paddingHorizontal: 4 },
  deleteButton: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  deleteButtonText: { fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
