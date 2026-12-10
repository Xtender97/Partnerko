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

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import type { ExpenseCategory, MonthlyBudget } from '@/storage/database';
import {
  formatMonthLabel,
  getAllCategories,
  parseAmountInput,
} from '@/utils/spending';

interface BudgetEditorModalProps {
  visible: boolean;
  monthKey: string;
  budgets: MonthlyBudget[];
  customCategories: ExpenseCategory[];
  isSaving: boolean;
  onClose: () => void;
  onSave: (entries: { categoryId: string | null; amount: number | null }[]) => Promise<void>;
}

function formatBudgetField(amount: number | undefined): string {
  if (amount === undefined) {
    return '';
  }
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

export function BudgetEditorModal({
  visible,
  monthKey,
  budgets,
  customCategories,
  isSaving,
  onClose,
  onSave,
}: BudgetEditorModalProps) {
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}>
      {visible ? (
        <BudgetEditorForm
          budgets={budgets}
          customCategories={customCategories}
          isSaving={isSaving}
          key={monthKey}
          monthKey={monthKey}
          onClose={onClose}
          onSave={onSave}
        />
      ) : null}
    </Modal>
  );
}

function BudgetEditorForm({
  monthKey,
  budgets,
  customCategories,
  isSaving,
  onClose,
  onSave,
}: Omit<BudgetEditorModalProps, 'visible'>) {
  const theme = useTheme();
  const { language, text } = useAppPreferences();

  const monthBudgets = budgets.filter((budget) => budget.month === monthKey);
  const existingTotal = monthBudgets.find((budget) => budget.categoryId === null);
  const initialCategoryTexts: Record<string, string> = {};
  for (const budget of monthBudgets) {
    if (budget.categoryId) {
      initialCategoryTexts[budget.categoryId] = formatBudgetField(budget.amount);
    }
  }

  const [totalText, setTotalText] = useState(formatBudgetField(existingTotal?.amount));
  const [categoryTexts, setCategoryTexts] =
    useState<Record<string, string>>(initialCategoryTexts);
  const [validationError, setValidationError] = useState<string | null>(null);

  const categories = getAllCategories(customCategories, language);
  const monthLabel = formatMonthLabel(monthKey, language);

  const handleSubmit = async () => {
    if (isSaving) {
      return;
    }

    const entries: { categoryId: string | null; amount: number | null }[] = [];

    const trimmedTotal = totalText.trim();
    if (!trimmedTotal) {
      entries.push({ categoryId: null, amount: null });
    } else {
      const parsedTotal = parseAmountInput(trimmedTotal);
      if (parsedTotal === null) {
        setValidationError(text.expenseAmountRequiredError);
        return;
      }
      entries.push({ categoryId: null, amount: parsedTotal });
    }

    for (const category of categories) {
      const raw = (categoryTexts[category.id] ?? '').trim();
      if (!raw) {
        entries.push({ categoryId: category.id, amount: null });
      } else {
        const parsed = parseAmountInput(raw);
        if (parsed === null) {
          setValidationError(`${category.name}: ${text.expenseAmountRequiredError}`);
          return;
        }
        entries.push({ categoryId: category.id, amount: parsed });
      }
    }

    setValidationError(null);
    await onSave(entries);
  };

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
        <Text style={[styles.headerTitle, { color: theme.text }]}>{text.budgetEditorTitle}</Text>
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

          <View style={[styles.noteCard, { backgroundColor: theme.backgroundSelected }]}>
            <Text style={[styles.monthTitle, { color: theme.primary }]}>{monthLabel}</Text>
            <Text style={[styles.noteText, { color: theme.textSecondary }]}>
              {text.budgetMonthIndependentNote} {text.budgetClearHint}
            </Text>
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.text }]}>{text.budgetTotalLabel}</Text>
            <TextInput
              accessibilityLabel={text.budgetTotalLabel}
              keyboardType="decimal-pad"
              onChangeText={(value) => {
                setTotalText(value);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              placeholder={text.budgetTotalPlaceholder}
              placeholderTextColor={theme.textMuted}
              style={[
                styles.totalInput,
                { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
              ]}
              value={totalText}
            />
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.text }]}>
              {text.budgetCategoryLimitsTitle}
            </Text>
            {categories.map((category) => (
              <View key={category.id} style={styles.categoryRow}>
                <View style={styles.categoryLabelWrap}>
                  <View style={[styles.categoryDot, { backgroundColor: category.color }]} />
                  <Text numberOfLines={1} style={[styles.categoryName, { color: theme.text }]}>
                    {category.name}
                  </Text>
                </View>
                <TextInput
                  accessibilityLabel={category.name}
                  keyboardType="decimal-pad"
                  onChangeText={(value) => {
                    setCategoryTexts((prev) => ({ ...prev, [category.id]: value }));
                    if (validationError) {
                      setValidationError(null);
                    }
                  }}
                  placeholder={text.budgetCategoryPlaceholder}
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.categoryInput,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.border,
                      color: theme.text,
                    },
                  ]}
                  value={categoryTexts[category.id] ?? ''}
                />
              </View>
            ))}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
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
  errorBanner: { borderRadius: 14, padding: 12 },
  errorBannerText: { fontSize: 14, fontWeight: '600' },
  noteCard: { borderRadius: 16, padding: 14, gap: 4 },
  monthTitle: { fontSize: 16, fontWeight: '800' },
  noteText: { fontSize: 13, lineHeight: 18 },
  card: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 12 },
  label: { fontSize: 14, fontWeight: '700' },
  totalInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 20,
    fontWeight: '700',
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  categoryLabelWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  categoryDot: { width: 10, height: 10, borderRadius: 5 },
  categoryName: { flex: 1, fontSize: 15, fontWeight: '600' },
  categoryInput: {
    width: 130,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'right',
  },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
});
