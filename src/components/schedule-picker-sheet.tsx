import {
  DateTimePicker,
  type DateTimePickerChangeEvent,
} from '@expo/ui/community/datetime-picker';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import {
  buildCalendarMonthGrid,
  formatClockTime,
  formatMonthYearLabel,
  getDefaultTaskDateTime,
  getWeekdayHeaders,
  isSameLocalDay,
  mergeCalendarDate,
  mergeClockTime,
} from '@/utils/task-schedule';
import {
  MAX_RECURRENCE_INTERVAL,
  MIN_RECURRENCE_INTERVAL,
  clampRecurrenceInterval,
  formatRecurrenceLabel,
  type RecurrenceUnit,
} from '@/utils/tasks';

type RecurrencePreset = 'none' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'custom';

export interface SchedulePickerResult {
  dateTimeIso: string;
  recurrenceUnit: RecurrenceUnit | null;
  recurrenceInterval: number | null;
}

interface SchedulePickerSheetProps {
  visible: boolean;
  mode: 'due' | 'alert';
  initialIso: string | null;
  initialRecurrenceUnit?: RecurrenceUnit | null;
  initialRecurrenceInterval?: number | null;
  onCancel: () => void;
  onConfirm: (result: SchedulePickerResult) => void;
}

function presetFromRecurrence(
  unit: RecurrenceUnit | null | undefined,
  interval: number | null | undefined,
): { preset: RecurrencePreset; unit: RecurrenceUnit; interval: number } {
  if (!unit || !interval) {
    return { preset: 'none', unit: 'week', interval: 1 };
  }
  const safeInterval = clampRecurrenceInterval(interval);
  if (unit === 'day' && safeInterval === 1) {
    return { preset: 'daily', unit: 'day', interval: 1 };
  }
  if (unit === 'week' && safeInterval === 1) {
    return { preset: 'weekly', unit: 'week', interval: 1 };
  }
  if (unit === 'month' && safeInterval === 1) {
    return { preset: 'monthly', unit: 'month', interval: 1 };
  }
  if (unit === 'month' && safeInterval === 3) {
    return { preset: 'quarterly', unit: 'month', interval: 3 };
  }
  return { preset: 'custom', unit, interval: safeInterval };
}

export function SchedulePickerSheet({
  visible,
  mode,
  initialIso,
  initialRecurrenceUnit = null,
  initialRecurrenceInterval = null,
  onCancel,
  onConfirm,
}: SchedulePickerSheetProps) {
  if (!visible) {
    return null;
  }

  return (
    <SchedulePickerSheetBody
      initialIso={initialIso}
      initialRecurrenceInterval={initialRecurrenceInterval}
      initialRecurrenceUnit={initialRecurrenceUnit}
      mode={mode}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

function SchedulePickerSheetBody({
  mode,
  initialIso,
  initialRecurrenceUnit,
  initialRecurrenceInterval,
  onCancel,
  onConfirm,
}: Omit<SchedulePickerSheetProps, 'visible'>) {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const { language, text } = useAppPreferences();

  const hasValidInitial = Boolean(initialIso && Number.isFinite(Date.parse(initialIso)));
  const initialDate = hasValidInitial
    ? new Date(Date.parse(initialIso as string))
    : getDefaultTaskDateTime(new Date());
  const initialRecurrence = presetFromRecurrence(initialRecurrenceUnit, initialRecurrenceInterval);

  const [draftIso, setDraftIso] = useState<string>(() => initialDate.toISOString());
  const [hasExplicitTime, setHasExplicitTime] = useState<boolean>(hasValidInitial);
  const [viewYear, setViewYear] = useState<number>(() => initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => initialDate.getMonth());
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [showRepeatOptions, setShowRepeatOptions] = useState(false);
  const [recurrencePreset, setRecurrencePreset] = useState<RecurrencePreset>(
    initialRecurrence.preset,
  );
  const [customUnit, setCustomUnit] = useState<RecurrenceUnit>(initialRecurrence.unit);
  const [customInterval, setCustomInterval] = useState<number>(initialRecurrence.interval);

  const selectedDate = new Date(Date.parse(draftIso));
  const { weekStartsOn, labels: weekdayLabels } = getWeekdayHeaders(language);
  const cells = buildCalendarMonthGrid(viewYear, viewMonth, weekStartsOn);

  const resolvedRecurrence: { unit: RecurrenceUnit | null; interval: number | null } =
    mode !== 'due' || recurrencePreset === 'none'
      ? { unit: null, interval: null }
      : recurrencePreset === 'daily'
        ? { unit: 'day', interval: 1 }
        : recurrencePreset === 'weekly'
          ? { unit: 'week', interval: 1 }
          : recurrencePreset === 'monthly'
            ? { unit: 'month', interval: 1 }
            : recurrencePreset === 'quarterly'
              ? { unit: 'month', interval: 3 }
              : { unit: customUnit, interval: customInterval };

  const recurrenceSummary =
    formatRecurrenceLabel(resolvedRecurrence.unit, resolvedRecurrence.interval, language) ??
    text.taskRepeatNoneLabel;

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (dayDate: Date, inCurrentMonth: boolean) => {
    if (!inCurrentMonth) {
      setViewYear(dayDate.getFullYear());
      setViewMonth(dayDate.getMonth());
    }
    if (hasExplicitTime) {
      setDraftIso((prev) => mergeCalendarDate(prev, dayDate));
    } else {
      setDraftIso(getDefaultTaskDateTime(dayDate).toISOString());
    }
  };

  const handleResetTime = () => {
    setHasExplicitTime(false);
    setShowTimePicker(false);
    setDraftIso((prev) => {
      const current = new Date(Date.parse(prev));
      return getDefaultTaskDateTime(current).toISOString();
    });
  };

  const handleTimeChange = (_event: DateTimePickerChangeEvent, pickedDate: Date) => {
    if (Platform.OS === 'android') {
      setShowTimePicker(false);
    }
    setHasExplicitTime(true);
    setDraftIso((prev) =>
      mergeClockTime(prev, pickedDate.getHours(), pickedDate.getMinutes()),
    );
  };

  const selectRecurrencePreset = (preset: RecurrencePreset) => {
    setRecurrencePreset(preset);
    if (preset === 'custom' && customInterval === 1) {
      setCustomInterval(2);
    }
    if (preset !== 'custom') {
      setShowRepeatOptions(false);
    }
  };

  const handleDone = () => {
    onConfirm({
      dateTimeIso: draftIso,
      recurrenceUnit: resolvedRecurrence.unit,
      recurrenceInterval: resolvedRecurrence.interval,
    });
  };

  const timeLabel = formatClockTime(draftIso);

  return (
    <View style={styles.overlay}>
      <Pressable
        accessibilityLabel={text.taskCancelButton}
        onPress={onCancel}
        style={styles.backdrop}
      />

      <View
        style={[
          styles.sheetCard,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}>
        <View style={[styles.sheetHeader, { borderBottomColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
            <Text style={[styles.cancelText, { color: theme.textSecondary }]}>
              {text.taskCancelButton}
            </Text>
          </Pressable>
          <Text style={[styles.sheetTitle, { color: theme.text }]}>
            {mode === 'due' ? text.taskScheduleSheetTitle : text.taskAlertSheetTitle}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={handleDone}
            style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
            <Text style={[styles.doneText, { color: theme.primary }]}>
              {text.taskDoneButton}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          bounces={false}
          contentContainerStyle={styles.sheetBody}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.monthBar}>
            <Text style={[styles.monthLabel, { color: theme.text }]}>
              {formatMonthYearLabel(viewYear, viewMonth, language)}
            </Text>
            <View style={styles.monthArrows}>
              <Pressable
                accessibilityLabel={text.taskPrevMonthAccessibility}
                accessibilityRole="button"
                onPress={goPrevMonth}
                style={({ pressed }) => [
                  styles.monthArrowButton,
                  { backgroundColor: theme.background },
                  pressed && styles.pressed,
                ]}>
                <SymbolView
                  name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
                  size={18}
                  tintColor={theme.text}
                />
              </Pressable>
              <Pressable
                accessibilityLabel={text.taskNextMonthAccessibility}
                accessibilityRole="button"
                onPress={goNextMonth}
                style={({ pressed }) => [
                  styles.monthArrowButton,
                  { backgroundColor: theme.background },
                  pressed && styles.pressed,
                ]}>
                <SymbolView
                  name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                  size={18}
                  tintColor={theme.text}
                />
              </Pressable>
            </View>
          </View>

          <View style={styles.weekdayRow}>
            {weekdayLabels.map((label, index) => (
              <View key={`${label}-${index}`} style={styles.weekdayCell}>
                <Text style={[styles.weekdayText, { color: theme.textMuted }]}>{label}</Text>
              </View>
            ))}
          </View>

          <View style={styles.calendarGrid}>
            {cells.map((cell) => {
              const isSelected = isSameLocalDay(cell.date, selectedDate);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  key={cell.key}
                  onPress={() => handleSelectDay(cell.date, cell.inCurrentMonth)}
                  style={styles.dayCell}>
                  <View
                    style={[
                      styles.dayCircle,
                      isSelected && { backgroundColor: theme.primary },
                      !isSelected &&
                        cell.isToday && {
                          borderWidth: 1.5,
                          borderColor: theme.primary,
                        },
                    ]}>
                    <Text
                      style={[
                        styles.dayText,
                        {
                          color: isSelected
                            ? theme.onPrimary
                            : cell.isToday
                              ? theme.primary
                              : cell.inCurrentMonth
                                ? theme.text
                                : theme.textMuted,
                          fontWeight: isSelected || cell.isToday ? '700' : '500',
                        },
                      ]}>
                      {cell.day}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          <Pressable
            accessibilityRole="button"
            disabled={Platform.OS === 'web'}
            onPress={() => {
              setShowRepeatOptions(false);
              setShowTimePicker((prev) => (Platform.OS === 'android' ? true : !prev));
            }}
            style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}>
            <SymbolView
              name={{ ios: 'clock', android: 'schedule', web: 'schedule' }}
              size={19}
              tintColor={hasExplicitTime ? theme.primary : theme.textSecondary}
            />
            {hasExplicitTime ? (
              <View style={styles.rowContent}>
                <View
                  style={[
                    styles.timePill,
                    { backgroundColor: theme.backgroundSelected, borderColor: theme.borderStrong },
                  ]}>
                  <Text style={[styles.timePillText, { color: theme.primary }]}>
                    {timeLabel}
                  </Text>
                  <Pressable
                    accessibilityLabel={text.taskClearAccessibility}
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={handleResetTime}>
                    <SymbolView
                      name={{ ios: 'xmark', android: 'close', web: 'close' }}
                      size={13}
                      tintColor={theme.primary}
                    />
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.rowContentSplit}>
                <Text style={[styles.rowLabel, { color: theme.text }]}>
                  {text.taskSetTimeLabel}
                </Text>
                <Text style={[styles.rowHint, { color: theme.textMuted }]}>{timeLabel}</Text>
              </View>
            )}
          </Pressable>

          {Platform.OS === 'ios' && showTimePicker ? (
            <View style={styles.iosTimePickerWrap}>
              <DateTimePicker
                accentColor={theme.primary}
                display="spinner"
                locale={language === 'sr' ? 'sr-Latn-RS' : 'en-US'}
                mode="time"
                onValueChange={handleTimeChange}
                themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
                value={selectedDate}
              />
            </View>
          ) : null}

          {mode === 'due' ? (
            <>
              <View style={[styles.divider, { backgroundColor: theme.border }]} />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setShowTimePicker(false);
                  setShowRepeatOptions((prev) => !prev);
                }}
                style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}>
                <SymbolView
                  name={{ ios: 'repeat', android: 'repeat', web: 'repeat' }}
                  size={19}
                  tintColor={recurrencePreset !== 'none' ? theme.primary : theme.textSecondary}
                />
                <View style={styles.rowContentSplit}>
                  <Text
                    style={[
                      styles.rowLabel,
                      {
                        color: recurrencePreset !== 'none' ? theme.primary : theme.text,
                        fontWeight: recurrencePreset !== 'none' ? '700' : '600',
                      },
                    ]}>
                    {recurrenceSummary}
                  </Text>
                  <SymbolView
                    name={{
                      ios: showRepeatOptions ? 'chevron.up' : 'chevron.down',
                      android: showRepeatOptions ? 'expand_less' : 'expand_more',
                      web: showRepeatOptions ? 'expand_less' : 'expand_more',
                    }}
                    size={16}
                    tintColor={theme.textMuted}
                  />
                </View>
              </Pressable>

              {showRepeatOptions ? (
                <View style={styles.repeatOptions}>
                  <View style={styles.repeatChipRow}>
                    <RepeatChip
                      label={text.taskRepeatNoneLabel}
                      selected={recurrencePreset === 'none'}
                      onPress={() => selectRecurrencePreset('none')}
                    />
                    <RepeatChip
                      label={text.taskRecurrenceDaily}
                      selected={recurrencePreset === 'daily'}
                      onPress={() => selectRecurrencePreset('daily')}
                    />
                    <RepeatChip
                      label={text.taskRecurrenceWeekly}
                      selected={recurrencePreset === 'weekly'}
                      onPress={() => selectRecurrencePreset('weekly')}
                    />
                    <RepeatChip
                      label={text.taskRecurrenceMonthly}
                      selected={recurrencePreset === 'monthly'}
                      onPress={() => selectRecurrencePreset('monthly')}
                    />
                    <RepeatChip
                      label={text.taskRecurrenceEveryThreeMonths}
                      selected={recurrencePreset === 'quarterly'}
                      onPress={() => selectRecurrencePreset('quarterly')}
                    />
                    <RepeatChip
                      label={text.taskRecurrenceCustom}
                      selected={recurrencePreset === 'custom'}
                      onPress={() => selectRecurrencePreset('custom')}
                    />
                  </View>

                  {recurrencePreset === 'custom' ? (
                    <View
                      style={[
                        styles.customRepeatBox,
                        { backgroundColor: theme.background, borderColor: theme.border },
                      ]}>
                      <Text style={[styles.customPrefix, { color: theme.textSecondary }]}>
                        {text.taskRecurrenceEveryPrefix}
                      </Text>
                      <View style={styles.stepperRow}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={customInterval <= MIN_RECURRENCE_INTERVAL}
                          onPress={() =>
                            setCustomInterval((prev) => clampRecurrenceInterval(prev - 1))
                          }
                          style={[
                            styles.stepperBtn,
                            { backgroundColor: theme.surface, borderColor: theme.border },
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
                            styles.stepperBtn,
                            { backgroundColor: theme.surface, borderColor: theme.border },
                            customInterval >= MAX_RECURRENCE_INTERVAL && styles.disabled,
                          ]}>
                          <Text style={[styles.stepperText, { color: theme.text }]}>+</Text>
                        </Pressable>
                      </View>
                      <View style={styles.repeatChipRow}>
                        <RepeatChip
                          label={text.taskRecurrenceDaysUnit}
                          selected={customUnit === 'day'}
                          onPress={() => setCustomUnit('day')}
                        />
                        <RepeatChip
                          label={text.taskRecurrenceWeeksUnit}
                          selected={customUnit === 'week'}
                          onPress={() => setCustomUnit('week')}
                        />
                        <RepeatChip
                          label={text.taskRecurrenceMonthsUnit}
                          selected={customUnit === 'month'}
                          onPress={() => setCustomUnit('month')}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </>
          ) : null}
        </ScrollView>
      </View>

      {Platform.OS === 'android' && showTimePicker ? (
        <DateTimePicker
          accentColor={theme.primary}
          is24Hour
          mode="time"
          negativeButton={{ label: text.taskCancelButton }}
          onDismiss={() => setShowTimePicker(false)}
          onValueChange={handleTimeChange}
          positiveButton={{ label: text.taskDoneButton }}
          presentation="dialog"
          themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
          value={selectedDate}
        />
      ) : null}
    </View>
  );
}

function RepeatChip({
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
        styles.repeatChip,
        {
          backgroundColor: selected ? theme.backgroundSelected : theme.background,
          borderColor: selected ? theme.primary : theme.border,
        },
        pressed && styles.pressed,
      ]}>
      <Text
        style={[
          styles.repeatChipText,
          { color: selected ? theme.primary : theme.textSecondary },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  headerAction: { minWidth: 56, paddingVertical: 4 },
  cancelText: { fontSize: 15, fontWeight: '600' },
  sheetTitle: { fontSize: 16, fontWeight: '700' },
  doneText: { fontSize: 15, fontWeight: '700', textAlign: 'right' },
  sheetBody: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 18 },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  monthLabel: { fontSize: 16, fontWeight: '700' },
  monthArrows: { flexDirection: 'row', gap: 8 },
  monthArrowButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayRow: { flexDirection: 'row', marginBottom: 4 },
  weekdayCell: { flex: 1, alignItems: 'center', paddingVertical: 4 },
  weekdayText: { fontSize: 12, fontWeight: '600' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
  dayCell: {
    width: '14.2857%',
    aspectRatio: 1.05,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: { fontSize: 14 },
  divider: { height: 1, marginVertical: 10 },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 42,
    paddingVertical: 4,
  },
  rowContent: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  rowContentSplit: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowLabel: { fontSize: 15, fontWeight: '600' },
  rowHint: { fontSize: 14, fontWeight: '500' },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  timePillText: { fontSize: 14, fontWeight: '700' },
  iosTimePickerWrap: { marginTop: 4, alignItems: 'center' },
  repeatOptions: { gap: 10, paddingTop: 6 },
  repeatChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  repeatChip: {
    minHeight: 34,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatChipText: { fontSize: 13, fontWeight: '600' },
  customRepeatBox: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  customPrefix: { fontSize: 13, fontWeight: '600' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepperBtn: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: { fontSize: 18, fontWeight: '700' },
  stepperValue: { minWidth: 28, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.72 },
});
