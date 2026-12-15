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
import type { ExpenseCategory, ExpenseInput, ExpenseItem } from '@/storage/database';
import { formatCreatedMeta } from '@/utils/author';
import {
  categorizeManualExpense,
  type CategorizationIndex,
} from '@/utils/expense-categorizer';
import { isIpsReceiptReference } from '@/utils/ips-qr';
import {
  CUSTOM_CATEGORY_COLORS,
  formatExpenseDateSection,
  formatQuantity,
  formatRsd,
  getAllCategories,
  isValidMonthKey,
  parseAmountInput,
  resolveCategory,
  roundRsdAmount,
} from '@/utils/spending';
import { formatTaskDateTime } from '@/utils/tasks';

interface ExpenseEditorModalProps {
  visible: boolean;
  expense: ExpenseItem | null;
  relatedReceiptExpenses?: ExpenseItem[];
  defaultMonthKey: string;
  customCategories: ExpenseCategory[];
  categorizationIndex?: CategorizationIndex;
  isSaving: boolean;
  onClose: () => void;
  onSave: (input: ExpenseInput) => Promise<void>;
  onCreateCategory: (input: { name: string; color: string }) => Promise<ExpenseCategory>;
  onDelete?: (expenseId: string) => Promise<void>;
}

function defaultSpentAtForMonth(monthKey: string): string {
  const now = new Date();
  if (!isValidMonthKey(monthKey)) {
    return now.toISOString();
  }
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1;
  if (year === now.getFullYear() && monthIndex === now.getMonth()) {
    return now.toISOString();
  }
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const day = Math.min(now.getDate(), daysInMonth);
  return new Date(year, monthIndex, day, 12, 0, 0, 0).toISOString();
}

function formatInputAmount(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

export function ExpenseEditorModal({
  visible,
  expense,
  relatedReceiptExpenses,
  defaultMonthKey,
  customCategories,
  categorizationIndex,
  isSaving,
  onClose,
  onSave,
  onCreateCategory,
  onDelete,
}: ExpenseEditorModalProps) {
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}>
      {visible ? (
        <ExpenseEditorForm
          categorizationIndex={categorizationIndex}
          customCategories={customCategories}
          defaultMonthKey={defaultMonthKey}
          expense={expense}
          isSaving={isSaving}
          key={expense?.id ?? `new-${defaultMonthKey}`}
          onClose={onClose}
          onCreateCategory={onCreateCategory}
          onDelete={onDelete}
          onSave={onSave}
          relatedReceiptExpenses={relatedReceiptExpenses}
        />
      ) : null}
    </Modal>
  );
}

function ExpenseEditorForm({
  expense,
  relatedReceiptExpenses,
  defaultMonthKey,
  customCategories,
  categorizationIndex,
  isSaving,
  onClose,
  onSave,
  onCreateCategory,
  onDelete,
}: Omit<ExpenseEditorModalProps, 'visible'>) {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const { language, text } = useAppPreferences();

  const [amountText, setAmountText] = useState(expense ? formatInputAmount(expense.amount) : '');
  const [title, setTitle] = useState(expense?.title ?? '');
  const [categoryId, setCategoryId] = useState(expense?.categoryId ?? 'groceries');
  const [hasManualCategoryChoice, setHasManualCategoryChoice] = useState(Boolean(expense));
  const [isAutoCategory, setIsAutoCategory] = useState(false);
  const [spentAt, setSpentAt] = useState(expense?.spentAt ?? defaultSpentAtForMonth(defaultMonthKey));
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [receiptScope, setReceiptScope] = useState<'whole' | 'part'>('whole');
  const [validationError, setValidationError] = useState<string | null>(null);

  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState<string>(CUSTOM_CATEGORY_COLORS[0]);
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);

  const allCategories = getAllCategories(customCategories, language);
  const dateLabels = {
    today: text.tasksDateToday,
    yesterday: text.tasksDateYesterday,
  };

  const applyToday = () => {
    const now = new Date();
    setSpentAt(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0).toISOString());
  };

  const applyYesterday = () => {
    const now = new Date();
    setSpentAt(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0, 0).toISOString(),
    );
  };

  const handleDateChange = (_event: DateTimePickerChangeEvent, selectedDate: Date) => {
    if (Platform.OS === 'android') {
      setShowDatePicker(false);
    }
    const existing = new Date(Date.parse(spentAt));
    const hours = Number.isFinite(existing.getTime()) ? existing.getHours() : 12;
    const minutes = Number.isFinite(existing.getTime()) ? existing.getMinutes() : 0;
    setSpentAt(
      new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate(),
        hours,
        minutes,
        0,
        0,
      ).toISOString(),
    );
  };

  const maybeApplyAutoCategory = (nextTitle: string, nextNotes: string) => {
    if (hasManualCategoryChoice || !categorizationIndex) {
      return;
    }
    const suggestion = categorizeManualExpense(nextTitle, nextNotes, categorizationIndex);
    if (suggestion.source !== 'fallback') {
      setCategoryId(suggestion.categoryId);
      setIsAutoCategory(true);
    } else if (isAutoCategory) {
      setCategoryId('groceries');
      setIsAutoCategory(false);
    }
  };

  const handleCreateCategory = async () => {
    if (isCreatingCategory) {
      return;
    }
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      return;
    }
    setIsCreatingCategory(true);
    try {
      const created = await onCreateCategory({ name: trimmed, color: newCategoryColor });
      setCategoryId(created.id);
      setHasManualCategoryChoice(true);
      setIsAutoCategory(false);
      setNewCategoryName('');
      setShowNewCategory(false);
    } catch (error) {
      setValidationError(error instanceof Error ? error.message : text.spendingSaveError);
    } finally {
      setIsCreatingCategory(false);
    }
  };

  const handleSubmit = async () => {
    if (isSaving) {
      return;
    }

    const parsedAmount = parseAmountInput(amountText);
    if (parsedAmount === null) {
      setValidationError(text.expenseAmountRequiredError);
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setValidationError(text.expenseTitleRequiredError);
      return;
    }

    setValidationError(null);
    await onSave({
      title: trimmedTitle,
      amount: parsedAmount,
      categoryId,
      spentAt,
      notes,
      receiptInvoiceNumber: expense?.receiptInvoiceNumber ?? null,
      receiptMerchant: expense?.receiptMerchant ?? null,
      receiptItems: expense?.receiptItems ?? null,
    });
  };

  const pickerValue = (() => {
    const parsed = Date.parse(spentAt);
    return Number.isFinite(parsed) ? new Date(parsed) : new Date();
  })();

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
          <Text style={[styles.headerCancelText, { color: theme.textSecondary }]}>
            {text.taskCancelButton}
          </Text>
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>
          {expense ? text.expenseEditorEditTitle : text.expenseEditorNewTitle}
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

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          {validationError ? (
            <View style={[styles.errorBanner, { backgroundColor: theme.errorSurface }]}>
              <Text style={[styles.errorBannerText, { color: theme.error }]}>
                {validationError}
              </Text>
            </View>
          ) : null}

          {expense
            ? (() => {
                const createdMeta = formatCreatedMeta(expense.createdBy, expense.createdAt, language, {
                  today: text.tasksDateToday,
                  tomorrow: text.tasksDateTomorrow,
                  yesterday: text.tasksDateYesterday,
                  addedPrefix: text.createdAddedPrefix,
                });
                return createdMeta ? (
                  <Text style={[styles.createdMetaText, { color: theme.textMuted }]}>
                    {createdMeta}
                  </Text>
                ) : null;
              })()
            : null}

          {expense &&
          (expense.receiptInvoiceNumber || (expense.receiptItems && expense.receiptItems.length > 0)) ? (
            (() => {
              const isIpsBill = isIpsReceiptReference(expense.receiptInvoiceNumber);
              const receiptParts =
                relatedReceiptExpenses && relatedReceiptExpenses.length > 0
                  ? relatedReceiptExpenses
                  : [expense];
              const isSplitReceipt = !isIpsBill && receiptParts.length > 1;
              const displayedParts =
                isSplitReceipt && receiptScope === 'whole' ? receiptParts : [expense];
              const receiptTotal = roundRsdAmount(
                displayedParts.reduce((sum, part) => sum + part.amount, 0),
              );
              const totalLineCount = displayedParts.reduce(
                (sum, part) => sum + (part.receiptItems?.length ?? 0),
                0,
              );
              const merchantTitle = expense.receiptMerchant ?? expense.title;
              const formattedDateTime = isIpsBill
                ? formatExpenseDateSection(expense.spentAt, language, dateLabels)
                : formatTaskDateTime(
                    expense.spentAt,
                    language,
                    {
                      today: text.tasksDateToday,
                      tomorrow: text.tasksDateTomorrow,
                      yesterday: text.tasksDateYesterday,
                    },
                    { includeTime: true },
                  );

              return (
                <View
                  style={[
                    styles.receiptCard,
                    { backgroundColor: theme.surface, borderColor: theme.borderStrong },
                  ]}>
                  <View style={styles.receiptHeader}>
                    <View style={[styles.receiptTitlePill, { backgroundColor: theme.backgroundSelected }]}>
                      <SymbolView
                        name={{ ios: 'qrcode', android: 'qr_code_2', web: 'qr_code_2' }}
                        size={15}
                        tintColor={theme.primary}
                      />
                      <Text style={[styles.receiptTitlePillText, { color: theme.primary }]}>
                        {isIpsBill ? text.expenseIpsBillTitle : text.expenseFullReceiptTitle}
                      </Text>
                    </View>
                    {expense.receiptInvoiceNumber && !isIpsBill ? (
                      <Text style={[styles.receiptInvoiceMeta, { color: theme.textMuted }]}>
                        {expense.receiptInvoiceNumber}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.receiptMerchantBlock}>
                    <Text style={[styles.receiptMerchantName, { color: theme.text }]}>
                      {merchantTitle}
                    </Text>
                    <Text style={[styles.receiptDateMeta, { color: theme.textSecondary }]}>
                      {formattedDateTime}
                      {totalLineCount > 0
                        ? ` · ${totalLineCount} ${text.spendingReceiptItemsCount}`
                        : ''}
                    </Text>
                  </View>

                  {isSplitReceipt ? (
                    <View
                      style={[
                        styles.receiptScopeBar,
                        { backgroundColor: theme.background, borderColor: theme.border },
                      ]}>
                      <Pressable
                        onPress={() => setReceiptScope('whole')}
                        style={[
                          styles.receiptScopeButton,
                          receiptScope === 'whole' && { backgroundColor: theme.primary },
                        ]}>
                        <Text
                          style={[
                            styles.receiptScopeText,
                            { color: receiptScope === 'whole' ? theme.onPrimary : theme.text },
                          ]}>
                          {text.expenseReceiptWhole} ({receiptParts.length})
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setReceiptScope('part')}
                        style={[
                          styles.receiptScopeButton,
                          receiptScope === 'part' && { backgroundColor: theme.primary },
                        ]}>
                        <Text
                          style={[
                            styles.receiptScopeText,
                            { color: receiptScope === 'part' ? theme.onPrimary : theme.text },
                          ]}>
                          {text.expenseReceiptThisPart}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {totalLineCount > 0 ? (
                    <>
                      <View style={[styles.receiptDashedDivider, { borderColor: theme.borderStrong }]} />

                      <View style={styles.receiptItemsStack}>
                        {displayedParts.map((part, groupIndex) => {
                          const partCategory = resolveCategory(
                            part.categoryId,
                            customCategories,
                            language,
                          );
                          const items = part.receiptItems ?? [];
                          return (
                            <View key={part.id} style={styles.receiptGroupBlock}>
                              {isSplitReceipt && receiptScope === 'whole' ? (
                                <View style={styles.receiptGroupHeader}>
                                  <View style={styles.receiptGroupCategoryWrap}>
                                    <View
                                      style={[
                                        styles.categoryDot,
                                        { backgroundColor: partCategory.color },
                                      ]}
                                    />
                                    <Text
                                      style={[
                                        styles.receiptGroupCategoryName,
                                        { color: partCategory.color },
                                      ]}>
                                      {partCategory.name}
                                    </Text>
                                  </View>
                                  <Text style={[styles.receiptGroupSubtotal, { color: theme.textSecondary }]}>
                                    {formatRsd(part.amount, language)}
                                  </Text>
                                </View>
                              ) : null}

                              {items.map((item, itemIndex) => (
                                <View
                                  key={`${groupIndex}-${itemIndex}-${item.name}`}
                                  style={styles.receiptLineRow}>
                                  <View style={styles.flex}>
                                    <Text style={[styles.receiptLineName, { color: theme.text }]}>
                                      {item.name}
                                    </Text>
                                    <Text style={[styles.receiptLineMeta, { color: theme.textSecondary }]}>
                                      {formatQuantity(item.quantity, language)} ×{' '}
                                      {formatRsd(item.unitPrice, language)}
                                    </Text>
                                  </View>
                                  <Text style={[styles.receiptLineTotal, { color: theme.text }]}>
                                    {formatRsd(item.totalPrice, language)}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          );
                        })}
                      </View>
                    </>
                  ) : null}

                  <View style={[styles.receiptDashedDivider, { borderColor: theme.borderStrong }]} />

                  <View style={styles.receiptTotalRow}>
                    <Text style={[styles.receiptTotalLabel, { color: theme.text }]}>
                      {text.expenseReceiptTotalLabel}
                    </Text>
                    <Text style={[styles.receiptTotalValue, { color: theme.primary }]}>
                      {formatRsd(receiptTotal, language)}
                    </Text>
                  </View>
                </View>
              );
            })()
          ) : null}

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.text }]}>{text.expenseAmountLabel}</Text>
            <TextInput
              accessibilityLabel={text.expenseAmountLabel}
              autoFocus={!expense}
              keyboardType="decimal-pad"
              onChangeText={(value) => {
                setAmountText(value);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              placeholder={text.expenseAmountPlaceholder}
              placeholderTextColor={theme.textMuted}
              style={[
                styles.amountInput,
                { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
              ]}
              value={amountText}
            />

            <Text style={[styles.label, styles.fieldSpacing, { color: theme.text }]}>
              {text.expenseTitleLabel}
            </Text>
            <TextInput
              accessibilityLabel={text.expenseTitleLabel}
              maxLength={140}
              onChangeText={(value) => {
                setTitle(value);
                maybeApplyAutoCategory(value, notes);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              placeholder={text.expenseTitlePlaceholder}
              placeholderTextColor={theme.textMuted}
              returnKeyType="done"
              style={[
                styles.input,
                { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
              ]}
              value={title}
            />

            <Text style={[styles.label, styles.fieldSpacing, { color: theme.text }]}>
              {text.expenseNotesLabel}
            </Text>
            <TextInput
              accessibilityLabel={text.expenseNotesLabel}
              maxLength={400}
              multiline
              numberOfLines={3}
              onChangeText={(value) => {
                setNotes(value);
                maybeApplyAutoCategory(title, value);
              }}
              placeholder={text.expenseNotesPlaceholder}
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
              <View style={styles.categoryHeaderLeft}>
                <Text style={[styles.label, { color: theme.text }]}>
                  {text.expenseCategoryLabel}
                </Text>
                {isAutoCategory ? (
                  <View
                    style={[
                      styles.autoBadge,
                      {
                        backgroundColor: theme.backgroundSelected,
                        borderColor: theme.borderStrong,
                      },
                    ]}>
                    <Text style={[styles.autoBadgeText, { color: theme.primary }]}>
                      {text.expenseCategoryAutoBadge}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Pressable
                onPress={() => setShowNewCategory((prev) => !prev)}
                style={styles.clearLink}>
                <Text style={[styles.clearLinkText, { color: theme.primary }]}>
                  + {text.expenseNewCategoryButton}
                </Text>
              </Pressable>
            </View>

            <View style={styles.chipRow}>
              {allCategories.map((category) => {
                const selected = categoryId === category.id;
                return (
                  <Pressable
                    key={category.id}
                    onPress={() => {
                      setCategoryId(category.id);
                      setHasManualCategoryChoice(true);
                      setIsAutoCategory(false);
                    }}
                    style={({ pressed }) => [
                      styles.categoryChip,
                      {
                        backgroundColor: selected ? category.color : theme.background,
                        borderColor: selected ? category.color : theme.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <View
                      style={[
                        styles.categoryDot,
                        { backgroundColor: selected ? '#FFFFFF' : category.color },
                      ]}
                    />
                    <Text
                      style={[
                        styles.categoryChipText,
                        { color: selected ? '#FFFFFF' : theme.text },
                      ]}>
                      {category.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {showNewCategory ? (
              <View style={[styles.newCategoryBox, { borderTopColor: theme.border }]}>
                <TextInput
                  accessibilityLabel={text.expenseNewCategoryPlaceholder}
                  maxLength={40}
                  onChangeText={setNewCategoryName}
                  placeholder={text.expenseNewCategoryPlaceholder}
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.input,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.border,
                      color: theme.text,
                    },
                  ]}
                  value={newCategoryName}
                />
                <View style={styles.colorRow}>
                  {CUSTOM_CATEGORY_COLORS.map((swatch) => {
                    const selected = newCategoryColor === swatch;
                    return (
                      <Pressable
                        key={swatch}
                        onPress={() => setNewCategoryColor(swatch)}
                        style={[
                          styles.colorSwatch,
                          { backgroundColor: swatch },
                          selected && { borderWidth: 3, borderColor: theme.text },
                        ]}
                      />
                    );
                  })}
                </View>
                <Pressable
                  disabled={!newCategoryName.trim() || isCreatingCategory}
                  onPress={() => void handleCreateCategory()}
                  style={({ pressed }) => [
                    styles.createCategoryButton,
                    { backgroundColor: theme.primary },
                    (!newCategoryName.trim() || isCreatingCategory) && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  {isCreatingCategory ? (
                    <ActivityIndicator color={theme.onPrimary} size="small" />
                  ) : (
                    <Text style={[styles.createCategoryButtonText, { color: theme.onPrimary }]}>
                      {text.expenseCreateCategoryButton}
                    </Text>
                  )}
                </Pressable>
              </View>
            ) : null}
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.text }]}>{text.expenseDateLabel}</Text>
            <Text style={[styles.selectedDateText, { color: theme.primary }]}>
              {formatExpenseDateSection(spentAt, language, dateLabels)}
            </Text>
            <View style={styles.chipRow}>
              <Pressable
                onPress={applyToday}
                style={({ pressed }) => [
                  styles.presetChip,
                  { backgroundColor: theme.background, borderColor: theme.border },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.presetChipText, { color: theme.text }]}>
                  {text.expenseTodayPreset}
                </Text>
              </Pressable>
              <Pressable
                onPress={applyYesterday}
                style={({ pressed }) => [
                  styles.presetChip,
                  { backgroundColor: theme.background, borderColor: theme.border },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.presetChipText, { color: theme.text }]}>
                  {text.expenseYesterdayPreset}
                </Text>
              </Pressable>
              {Platform.OS !== 'web' ? (
                <Pressable
                  onPress={() => setShowDatePicker(true)}
                  style={({ pressed }) => [
                    styles.presetChip,
                    {
                      backgroundColor: showDatePicker ? theme.primary : theme.background,
                      borderColor: showDatePicker ? theme.primary : theme.border,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.presetChipText,
                      { color: showDatePicker ? theme.onPrimary : theme.text },
                    ]}>
                    {text.expensePickDateButton}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {Platform.OS === 'ios' && showDatePicker ? (
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.label, { color: theme.text }]}>{text.expenseDateLabel}</Text>
                <Pressable onPress={() => setShowDatePicker(false)} style={styles.clearLink}>
                  <Text style={[styles.clearLinkText, { color: theme.primary }]}>
                    {text.taskDoneButton}
                  </Text>
                </Pressable>
              </View>
              <DateTimePicker
                accentColor={theme.primary}
                display="inline"
                locale={language === 'sr' ? 'sr-Latn-RS' : 'en-US'}
                mode="date"
                onValueChange={handleDateChange}
                themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
                value={pickerValue}
              />
            </View>
          ) : null}

          {expense && onDelete ? (
            <Pressable
              accessibilityRole="button"
              disabled={isSaving}
              onPress={() => void onDelete(expense.id)}
              style={({ pressed }) => [
                styles.deleteButton,
                { backgroundColor: theme.errorSurface, borderColor: theme.errorSurface },
                isSaving && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.deleteButtonText, { color: theme.error }]}>
                {text.expenseDeleteButton}
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {Platform.OS === 'android' && showDatePicker ? (
        <DateTimePicker
          accentColor={theme.primary}
          mode="date"
          negativeButton={{ label: text.taskCancelButton }}
          onDismiss={() => setShowDatePicker(false)}
          onValueChange={handleDateChange}
          positiveButton={{ label: text.taskDoneButton }}
          presentation="dialog"
          themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
          value={pickerValue}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerAction: { minWidth: 68, paddingVertical: 6 },
  headerCancelText: { fontSize: 16, fontWeight: '500' },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  headerSaveButton: {
    minWidth: 76,
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSaveText: { fontSize: 15, fontWeight: '700' },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 40 },
  createdMetaText: { fontSize: 12, lineHeight: 16, paddingHorizontal: 4 },
  errorBanner: { borderRadius: 14, padding: 12 },
  errorBannerText: { fontSize: 14, fontWeight: '600' },
  receiptCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  receiptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  receiptTitlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  receiptTitlePillText: { fontSize: 12, fontWeight: '700' },
  receiptInvoiceMeta: { fontSize: 11, fontWeight: '600' },
  receiptMerchantBlock: { gap: 2 },
  receiptMerchantName: { fontSize: 17, fontWeight: '800' },
  receiptDateMeta: { fontSize: 13 },
  receiptScopeBar: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  receiptScopeButton: {
    flex: 1,
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  receiptScopeText: { fontSize: 12, fontWeight: '700' },
  receiptDashedDivider: {
    borderBottomWidth: 1,
    borderStyle: 'dashed',
  },
  receiptItemsStack: { gap: 12 },
  receiptGroupBlock: { gap: 8 },
  receiptGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  receiptGroupCategoryWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  receiptGroupCategoryName: { fontSize: 12, fontWeight: '700' },
  receiptGroupSubtotal: { fontSize: 12, fontWeight: '700' },
  receiptLineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  receiptLineName: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
  receiptLineMeta: { fontSize: 12, marginTop: 1 },
  receiptLineTotal: { fontSize: 13, fontWeight: '700' },
  receiptTotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  receiptTotalLabel: { fontSize: 15, fontWeight: '800' },
  receiptTotalValue: { fontSize: 18, fontWeight: '800' },
  card: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 10 },
  label: { fontSize: 14, fontWeight: '700' },
  fieldSpacing: { marginTop: 6 },
  amountInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 22,
    fontWeight: '700',
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  notesInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    minHeight: 74,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  categoryHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  autoBadge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  autoBadgeText: { fontSize: 11, fontWeight: '700' },
  clearLink: { paddingVertical: 4, paddingHorizontal: 4 },
  clearLinkText: { fontSize: 13, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  categoryDot: { width: 8, height: 8, borderRadius: 4 },
  categoryChipText: { fontSize: 13, fontWeight: '600' },
  newCategoryBox: {
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  colorSwatch: { width: 28, height: 28, borderRadius: 14 },
  createCategoryButton: {
    alignSelf: 'flex-start',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  createCategoryButtonText: { fontSize: 14, fontWeight: '700' },
  selectedDateText: { fontSize: 15, fontWeight: '600' },
  presetChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  presetChipText: { fontSize: 13, fontWeight: '600' },
  deleteButton: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 14,
    alignItems: 'center',
  },
  deleteButtonText: { fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
});
