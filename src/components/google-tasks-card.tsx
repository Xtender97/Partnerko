import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { useSync } from '@/providers/sync-provider';
import { isGoogleDriveConfigured } from '@/services/google-drive';
import { connectGoogleTasks, resetGoogleTasksTokenCache } from '@/services/google-tasks';
import {
  deleteGoogleTasksImportConfig,
  getGoogleTasksImportConfig,
  getShoppingLists,
  saveGoogleTasksImportConfig,
  type ShoppingList,
} from '@/storage/database';
import {
  DEFAULT_GOOGLE_TASKS_PREFIX,
  parsePrefixes,
  type GoogleTasksFilterMode,
  type GoogleTasksImportConfig,
} from '@/utils/google-tasks-import';
import {
  DEFAULT_SHOPPING_LIST_ID,
  resolveItemListId,
  resolveShoppingLists,
} from '@/utils/shopping-list';

/**
 * Settings card for the opt-in Google Tasks voice import bridge (Gemini / "Hey Google" -> Partnerko).
 */
export function GoogleTasksCard() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { language, text } = useAppPreferences();
  const { googleTasksError, syncVersion, triggerGoogleTasksImport } = useSync();

  const [config, setConfig] = useState<GoogleTasksImportConfig | null>(null);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [prefixInput, setPrefixInput] = useState(DEFAULT_GOOGLE_TASKS_PREFIX);
  const [busyAction, setBusyAction] = useState<'connect' | 'import' | 'disconnect' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [prefixError, setPrefixError] = useState<string | null>(null);

  const googleConfigured = isGoogleDriveConfigured();

  const loadData = useCallback(async () => {
    try {
      const [loadedConfig, loadedLists] = await Promise.all([
        getGoogleTasksImportConfig(db),
        getShoppingLists(db),
      ]);
      setConfig(loadedConfig);
      setShoppingLists(loadedLists);
      if (loadedConfig) {
        setPrefixInput(loadedConfig.prefix);
      }
    } catch (error) {
      console.error('Failed to load Google Tasks import settings.', error);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  useEffect(() => {
    if (syncVersion === 0) {
      return;
    }

    let active = true;
    Promise.all([getGoogleTasksImportConfig(db), getShoppingLists(db)])
      .then(([loadedConfig, loadedLists]) => {
        if (!active) {
          return;
        }
        setConfig(loadedConfig);
        setShoppingLists(loadedLists);
        if (loadedConfig) {
          setPrefixInput(loadedConfig.prefix);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to reload Google Tasks import settings.', error);
      });

    return () => {
      active = false;
    };
  }, [db, syncVersion]);

  const resolvedLists = useMemo(
    () => resolveShoppingLists(shoppingLists, text.defaultShoppingListName),
    [shoppingLists, text.defaultShoppingListName],
  );

  const activeListIds = useMemo(
    () => new Set(resolvedLists.map((list) => list.id)),
    [resolvedLists],
  );

  const selectedTargetListId = config
    ? resolveItemListId(config.targetListId, activeListIds)
    : DEFAULT_SHOPPING_LIST_ID;

  const firstPrefix = useMemo(() => {
    const parsed = parsePrefixes(prefixInput);
    return parsed[0] ?? 'Partnerko';
  }, [prefixInput]);

  const updateConfig = useCallback(
    async (patch: Partial<GoogleTasksImportConfig>) => {
      if (!config) {
        return;
      }
      const next: GoogleTasksImportConfig = {
        ...config,
        ...patch,
      };
      setConfig(next);
      try {
        await saveGoogleTasksImportConfig(db, next);
      } catch (error) {
        console.error('Failed to save Google Tasks import settings.', error);
        setActionError(error instanceof Error ? error.message : text.saveError);
      }
    },
    [config, db, text.saveError],
  );

  const formatImportResultMessage = useCallback(
    (
      result: Awaited<ReturnType<typeof triggerGoogleTasksImport>>,
      accountEmail: string,
    ): string => {
      if (!result) {
        return text.googleTasksNoNewItemsMessage;
      }
      if (result.importedCount > 0) {
        return text.googleTasksImportedMessage.replace('{count}', String(result.importedCount));
      }
      if (result.fetchedTasksCount === 0) {
        return text.googleTasksNoOpenTasksMessage.replace('{email}', accountEmail);
      }
      if (result.skippedDuplicateCount > 0) {
        return text.googleTasksAlreadyOnListMessage.replace(
          '{count}',
          String(result.skippedDuplicateCount),
        );
      }
      if (result.sampleUnmatchedTitles.length > 0) {
        return text.googleTasksNoMatchDiagnosticMessage
          .replace('{count}', String(result.fetchedTasksCount))
          .replace('{sample}', result.sampleUnmatchedTitles.join('", "'));
      }
      return text.googleTasksNoNewItemsMessage;
    },
    [
      text.googleTasksAlreadyOnListMessage,
      text.googleTasksImportedMessage,
      text.googleTasksNoMatchDiagnosticMessage,
      text.googleTasksNoNewItemsMessage,
      text.googleTasksNoOpenTasksMessage,
    ],
  );

  const handleConnect = async () => {
    if (busyAction) {
      return;
    }

    setBusyAction('connect');
    setActionError(null);
    setStatusMessage(null);
    try {
      const { accountEmail } = await connectGoogleTasks();
      const nextConfig: GoogleTasksImportConfig = {
        enabled: true,
        accountEmail,
        filterMode: config?.filterMode ?? 'prefix',
        prefix: config?.prefix ?? DEFAULT_GOOGLE_TASKS_PREFIX,
        targetListId: config?.targetListId ?? DEFAULT_SHOPPING_LIST_ID,
        splitMultiItems: config?.splitMultiItems ?? true,
        lastImportedAt: config?.lastImportedAt ?? null,
        lastImportedCount: config?.lastImportedCount ?? 0,
      };
      await saveGoogleTasksImportConfig(db, nextConfig);
      setConfig(nextConfig);
      setPrefixInput(nextConfig.prefix);

      const result = await triggerGoogleTasksImport();
      await loadData();
      setStatusMessage(formatImportResultMessage(result, accountEmail));
      if (result && result.failedCompleteCount > 0) {
        setActionError(text.googleTasksCompleteWarning);
      }
    } catch (error) {
      console.error('Failed to connect Google Tasks.', error);
      setActionError(error instanceof Error ? error.message : text.driveActionError);
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportNow = async () => {
    if (busyAction || !config) {
      return;
    }

    if (config.filterMode === 'prefix' && parsePrefixes(prefixInput).length === 0) {
      setPrefixError(text.googleTasksPrefixEmptyError);
      return;
    }

    setBusyAction('import');
    setActionError(null);
    setStatusMessage(null);
    setPrefixError(null);
    try {
      if (config.prefix !== prefixInput) {
        await updateConfig({ prefix: prefixInput });
      }
      const result = await triggerGoogleTasksImport();
      await loadData();
      setStatusMessage(formatImportResultMessage(result, config.accountEmail));
      if (result && result.failedCompleteCount > 0) {
        setActionError(text.googleTasksCompleteWarning);
      }
    } catch (error) {
      console.error('Manual Google Tasks import failed.', error);
      setActionError(error instanceof Error ? error.message : text.driveActionError);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async () => {
    if (busyAction) {
      return;
    }

    setBusyAction('disconnect');
    setActionError(null);
    setStatusMessage(null);
    setPrefixError(null);
    try {
      resetGoogleTasksTokenCache();
      await deleteGoogleTasksImportConfig(db);
      setConfig(null);
      setStatusMessage(text.googleTasksDisconnectedMessage);
    } catch (error) {
      console.error('Failed to disconnect Google Tasks.', error);
      setActionError(error instanceof Error ? error.message : text.saveError);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectFilterMode = (mode: GoogleTasksFilterMode) => {
    if (!config || config.filterMode === mode) {
      return;
    }
    setPrefixError(null);
    void updateConfig({ filterMode: mode });
  };

  const handleSavePrefix = () => {
    if (!config) {
      return;
    }
    if (config.filterMode === 'prefix' && parsePrefixes(prefixInput).length === 0) {
      setPrefixError(text.googleTasksPrefixEmptyError);
      return;
    }
    setPrefixError(null);
    if (prefixInput !== config.prefix) {
      void updateConfig({ prefix: prefixInput });
    }
  };

  const visibleError = actionError ?? googleTasksError;
  const lastImportedAt = config?.lastImportedAt ?? null;
  const formattedLastChecked = useMemo(() => {
    if (!lastImportedAt) {
      return null;
    }
    try {
      const date = new Date(lastImportedAt);
      if (Number.isNaN(date.getTime())) {
        return null;
      }
      return date.toLocaleString(language === 'sr' ? 'sr-RS' : 'en-US', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [lastImportedAt, language]);

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.heading}>
        <View style={[styles.iconBox, { backgroundColor: theme.backgroundSelected }]}>
          <Text style={[styles.iconText, { color: theme.primary }]}>✓</Text>
        </View>
        <View style={styles.headingCopy}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>{text.googleTasksTitle}</Text>
          <Text
            style={[
              styles.statusLabel,
              { color: config?.enabled ? theme.primary : theme.textSecondary },
            ]}>
            {config?.enabled
              ? text.googleTasksConnectedStatus
              : text.googleTasksDisconnectedStatus}
          </Text>
        </View>
      </View>

      <Text style={[styles.description, { color: theme.textSecondary }]}>
        {text.googleTasksSubtitle}
      </Text>

      <View style={[styles.tipBox, { backgroundColor: theme.backgroundSelected }]}>
        <Text style={[styles.tipText, { color: theme.textSecondary }]}>
          {text.googleTasksVoiceTip}
        </Text>
      </View>

      {config?.enabled ? (
        <View style={[styles.accountBox, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <Text style={[styles.accountEmail, { color: theme.primary }]}>{config.accountEmail}</Text>
          {formattedLastChecked ? (
            <Text style={[styles.lastChecked, { color: theme.textMuted }]}>
              {text.googleTasksLastCheckedLabel} {formattedLastChecked}
            </Text>
          ) : null}
        </View>
      ) : null}

      {!config?.enabled ? (
        <>
          {visibleError ? (
            <View style={[styles.feedbackBox, { backgroundColor: theme.errorSurface }]}>
              <Text accessibilityRole="alert" style={[styles.feedbackText, { color: theme.error }]}>
                {text.googleTasksActionError} {visibleError}
              </Text>
            </View>
          ) : null}
          {statusMessage ? (
            <View style={[styles.feedbackBox, { backgroundColor: theme.backgroundSelected }]}>
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.feedbackText, { color: theme.primary }]}>
                {statusMessage}
              </Text>
            </View>
          ) : null}
          <ActionButton
            disabled={!googleConfigured || busyAction !== null}
            label={text.googleTasksConnectButton}
            loading={busyAction === 'connect'}
            onPress={() => void handleConnect()}
          />
        </>
      ) : (
        <>
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: theme.text }]}>
              {text.googleTasksFilterModeLabel}
            </Text>
            <View style={styles.radioRow}>
              <RadioOption
                label={text.googleTasksFilterPrefix}
                onPress={() => handleSelectFilterMode('prefix')}
                selected={config.filterMode === 'prefix'}
              />
              <RadioOption
                label={text.googleTasksFilterAll}
                onPress={() => handleSelectFilterMode('all')}
                selected={config.filterMode === 'all'}
              />
            </View>
          </View>

          {config.filterMode === 'prefix' ? (
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: theme.text }]}>
                {text.googleTasksPrefixLabel}
              </Text>
              <TextInput
                accessibilityLabel={text.googleTasksPrefixLabel}
                autoCapitalize="none"
                autoCorrect={false}
                onBlur={handleSavePrefix}
                onChangeText={(value) => {
                  setPrefixInput(value);
                  setPrefixError(null);
                }}
                onSubmitEditing={handleSavePrefix}
                placeholder={text.googleTasksPrefixPlaceholder}
                placeholderTextColor={theme.textMuted}
                returnKeyType="done"
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.background,
                    borderColor: prefixError ? theme.error : theme.border,
                    color: theme.text,
                  },
                ]}
                value={prefixInput}
              />
              {prefixError ? (
                <Text accessibilityRole="alert" style={[styles.fieldError, { color: theme.error }]}>
                  {prefixError}
                </Text>
              ) : (
                <Text style={[styles.helperText, { color: theme.textMuted }]}>
                  {text.googleTasksPrefixExample.replace('{prefix}', firstPrefix)}
                </Text>
              )}
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: theme.text }]}>
              {text.googleTasksTargetListLabel}
            </Text>
            <View style={styles.chipWrap}>
              {resolvedLists.map((list) => {
                const selected = list.id === selectedTargetListId;
                return (
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    key={list.id}
                    onPress={() => void updateConfig({ targetListId: list.id })}
                    style={({ pressed }) => [
                      styles.listChip,
                      selected
                        ? { backgroundColor: list.color, borderColor: list.color }
                        : { backgroundColor: theme.background, borderColor: theme.border },
                      pressed && styles.pressed,
                    ]}>
                    <View
                      style={[
                        styles.listDot,
                        { backgroundColor: selected ? '#FFFFFF' : list.color },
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
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.toggleRow, { borderColor: theme.border }]}>
            <View style={styles.toggleCopy}>
              <Text style={[styles.sectionLabel, { color: theme.text }]}>
                {text.googleTasksSplitTitle}
              </Text>
              <Text style={[styles.helperText, { color: theme.textSecondary }]}>
                {text.googleTasksSplitSubtitle}
              </Text>
            </View>
            <Switch
              accessibilityLabel={text.googleTasksSplitTitle}
              onValueChange={(value) => void updateConfig({ splitMultiItems: value })}
              thumbColor={theme.surface}
              trackColor={{ false: theme.borderStrong, true: theme.primary }}
              value={config.splitMultiItems}
            />
          </View>

          <Text style={[styles.autoImportNote, { color: theme.textMuted }]}>
            {text.googleTasksAutoImportNote}
          </Text>

          {visibleError ? (
            <View style={[styles.feedbackBox, { backgroundColor: theme.errorSurface }]}>
              <Text accessibilityRole="alert" style={[styles.feedbackText, { color: theme.error }]}>
                {text.googleTasksActionError} {visibleError}
              </Text>
            </View>
          ) : null}

          {statusMessage ? (
            <View style={[styles.feedbackBox, { backgroundColor: theme.backgroundSelected }]}>
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.feedbackText, { color: theme.primary }]}>
                {statusMessage}
              </Text>
            </View>
          ) : null}

          <ActionButton
            disabled={busyAction !== null}
            label={text.googleTasksImportNowButton}
            loading={busyAction === 'import'}
            onPress={() => void handleImportNow()}
          />
          {visibleError ? (
            <ActionButton
              disabled={!googleConfigured || busyAction !== null}
              label={text.googleTasksReconnectButton}
              loading={busyAction === 'connect'}
              onPress={() => void handleConnect()}
              secondary
            />
          ) : null}
          <ActionButton
            disabled={busyAction !== null}
            label={text.googleTasksDisconnectButton}
            loading={busyAction === 'disconnect'}
            onPress={() => void handleDisconnect()}
            secondary
          />
        </>
      )}
    </View>
  );
}

function RadioOption({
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
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.radioOption,
        {
          backgroundColor: selected ? theme.backgroundSelected : theme.background,
          borderColor: selected ? theme.primary : theme.border,
        },
        pressed && styles.pressed,
      ]}>
      <Text
        numberOfLines={1}
        style={[styles.radioLabel, { color: selected ? theme.primary : theme.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function ActionButton({
  label,
  loading,
  disabled,
  onPress,
  secondary = false,
}: {
  label: string;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
  secondary?: boolean;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        {
          backgroundColor: secondary ? theme.surface : theme.primary,
          borderColor: secondary ? theme.border : theme.primary,
        },
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}>
      {loading ? (
        <ActivityIndicator color={secondary ? theme.primary : theme.onPrimary} size="small" />
      ) : (
        <Text style={[styles.actionButtonText, { color: secondary ? theme.primary : theme.onPrimary }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 22, padding: 17, marginBottom: 14 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 19, fontWeight: '800' },
  headingCopy: { flex: 1, gap: 3 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  statusLabel: { fontSize: 12, fontWeight: '600' },
  description: { fontSize: 14, lineHeight: 20, marginTop: 12 },
  tipBox: { borderRadius: 15, padding: 12, marginTop: 12 },
  tipText: { fontSize: 12, lineHeight: 18 },
  accountBox: { borderWidth: 1, borderRadius: 14, padding: 12, marginTop: 12, gap: 4 },
  accountEmail: { fontSize: 13, fontWeight: '700' },
  lastChecked: { fontSize: 12 },
  feedbackBox: { borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12 },
  feedbackText: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
  section: { marginTop: 16, gap: 8 },
  sectionLabel: { fontSize: 13, fontWeight: '700' },
  radioRow: { flexDirection: 'row', gap: 8 },
  radioOption: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  radioLabel: { fontSize: 13, fontWeight: '600' },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 13,
    fontSize: 14,
  },
  fieldError: { fontSize: 12, lineHeight: 17 },
  helperText: { fontSize: 12, lineHeight: 17 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  listChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: '100%',
  },
  listDot: { width: 8, height: 8, borderRadius: 4 },
  listChipText: { fontSize: 13, fontWeight: '600' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderTopWidth: 1,
    marginTop: 16,
    paddingTop: 14,
  },
  toggleCopy: { flex: 1, gap: 3 },
  autoImportNote: { fontSize: 12, lineHeight: 17, marginTop: 14 },
  actionButton: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 12,
  },
  actionButtonText: { fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
