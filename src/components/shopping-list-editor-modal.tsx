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

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import {
  MAX_SHOPPING_LIST_NAME_LENGTH,
  SHOPPING_LIST_COLORS,
  type ResolvedShoppingList,
} from '@/utils/shopping-list';

interface ShoppingListEditorModalProps {
  visible: boolean;
  list: ResolvedShoppingList | null;
  itemCount: number;
  isSaving: boolean;
  onClose: () => void;
  onSave: (input: { name: string; color: string }) => Promise<void>;
  onDelete?: (listId: string) => Promise<void>;
}

export function ShoppingListEditorModal({
  visible,
  list,
  itemCount,
  isSaving,
  onClose,
  onSave,
  onDelete,
}: ShoppingListEditorModalProps) {
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}>
      {visible ? (
        <ShoppingListEditorForm
          isSaving={isSaving}
          itemCount={itemCount}
          key={list?.id ?? 'new'}
          list={list}
          onClose={onClose}
          onDelete={onDelete}
          onSave={onSave}
        />
      ) : null}
    </Modal>
  );
}

function ShoppingListEditorForm({
  list,
  itemCount,
  isSaving,
  onClose,
  onSave,
  onDelete,
}: Omit<ShoppingListEditorModalProps, 'visible'>) {
  const theme = useTheme();
  const { text } = useAppPreferences();

  const [name, setName] = useState(list?.name ?? '');
  const [color, setColor] = useState(list?.color ?? SHOPPING_LIST_COLORS[0]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const handleSubmit = async () => {
    if (isSaving) {
      return;
    }

    const trimmed = name.trim();
    if (!trimmed) {
      setValidationError(text.listNameRequiredError);
      return;
    }

    setValidationError(null);
    await onSave({ name: trimmed, color });
  };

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
            {list ? text.listEditorEditTitle : text.listEditorNewTitle}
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
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.label, { color: theme.text }]}>{text.listNameLabel}</Text>
            <TextInput
              accessibilityLabel={text.listNameLabel}
              autoFocus={!list}
              maxLength={MAX_SHOPPING_LIST_NAME_LENGTH}
              onChangeText={(nextValue) => {
                setName(nextValue);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              onSubmitEditing={() => void handleSubmit()}
              placeholder={text.listNamePlaceholder}
              placeholderTextColor={theme.textMuted}
              returnKeyType="done"
              style={[
                styles.input,
                {
                  backgroundColor: theme.background,
                  borderColor: validationError ? theme.error : theme.border,
                  color: theme.text,
                },
              ]}
              value={name}
            />
            {validationError ? (
              <Text style={[styles.errorText, { color: theme.error }]}>{validationError}</Text>
            ) : null}

            <Text style={[styles.label, styles.colorLabel, { color: theme.text }]}>
              {text.listColorLabel}
            </Text>
            <View style={styles.swatchRow}>
              {SHOPPING_LIST_COLORS.map((swatchColor) => {
                const selected = color === swatchColor;
                return (
                  <Pressable
                    accessibilityLabel={swatchColor}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    key={swatchColor}
                    onPress={() => setColor(swatchColor)}
                    style={({ pressed }) => [
                      styles.swatchOuter,
                      {
                        borderColor: selected ? theme.text : 'transparent',
                      },
                      pressed && styles.pressed,
                    ]}>
                    <View style={[styles.swatchInner, { backgroundColor: swatchColor }]}>
                      {selected ? (
                        <SymbolView
                          name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                          size={14}
                          tintColor="#FFFFFF"
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {list?.isDefault ? (
            <View style={[styles.noteBox, { backgroundColor: theme.backgroundSelected }]}>
              <SymbolView
                name={{ ios: 'info.circle', android: 'info', web: 'info' }}
                size={16}
                tintColor={theme.primary}
              />
              <Text style={[styles.noteText, { color: theme.textSecondary }]}>
                {text.listDefaultCannotDeleteNote}
              </Text>
            </View>
          ) : null}

          {list && !list.isDefault && onDelete ? (
            confirmingDelete ? (
              <View
                style={[
                  styles.confirmCard,
                  { backgroundColor: theme.errorSurface, borderColor: theme.error },
                ]}>
                <Text style={[styles.confirmTitle, { color: theme.error }]}>
                  {text.listDeleteConfirmTitle}
                </Text>
                <Text style={[styles.confirmBody, { color: theme.text }]}>
                  {itemCount > 0 ? text.listDeleteConfirmWithItems : text.listDeleteConfirmEmpty}
                </Text>
                <View style={styles.confirmActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSaving}
                    onPress={() => setConfirmingDelete(false)}
                    style={({ pressed }) => [
                      styles.confirmCancelButton,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.confirmCancelText, { color: theme.text }]}>
                      {text.taskCancelButton}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSaving}
                    onPress={() => void onDelete(list.id)}
                    style={({ pressed }) => [
                      styles.confirmDeleteButton,
                      { backgroundColor: theme.error },
                      isSaving && styles.disabled,
                      pressed && styles.pressed,
                    ]}>
                    {isSaving ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.confirmDeleteText}>{text.listDeleteConfirmButton}</Text>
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
                  {text.listDeleteButton}
                </Text>
              </Pressable>
            )
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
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
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerButton: {
    minWidth: 64,
    minHeight: 36,
    justifyContent: 'center',
  },
  headerCancelText: {
    fontSize: 15,
    fontWeight: '600',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  headerSaveButton: {
    minWidth: 74,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSaveText: {
    fontSize: 14,
    fontWeight: '700',
  },
  content: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 40,
    gap: 16,
  },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  colorLabel: {
    marginTop: 6,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 2,
  },
  swatchOuter: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
  },
  swatchInner: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 16,
    padding: 14,
  },
  noteText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  deleteButton: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  confirmCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  confirmTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  confirmBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  confirmCancelButton: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
  confirmDeleteButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  confirmDeleteText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
