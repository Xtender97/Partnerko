import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';

/**
 * Displays app version and OTA update status/controls in Settings.
 */
export function AppUpdatesCard() {
  const theme = useTheme();
  const { text } = useAppPreferences();
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';
  const updatesEnabled = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.cardTitle, { color: theme.text }]}>{text.updatesTitle}</Text>
      <Text style={[styles.description, { color: theme.textSecondary }]}>
        {text.updatesSubtitle}
      </Text>

      {updatesEnabled ? (
        <EnabledUpdatesSection appVersion={appVersion} />
      ) : (
        <>
          <View style={[styles.metaBox, { backgroundColor: theme.backgroundSelected }]}>
            <MetadataRow label={text.updatesVersionLabel} value={appVersion} />
          </View>
          <Text style={[styles.disabledNote, { color: theme.textSecondary }]}>
            {text.updatesDisabledNote}
          </Text>
        </>
      )}
    </View>
  );
}

function EnabledUpdatesSection({ appVersion }: { appVersion: string }) {
  const theme = useTheme();
  const { text } = useAppPreferences();
  const { currentlyRunning, isChecking, isDownloading, isUpdatePending, checkError, downloadError } =
    Updates.useUpdates();
  const [actionLoading, setActionLoading] = useState(false);
  const [upToDate, setUpToDate] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isBusy = actionLoading || isChecking || isDownloading;
  const sourceValue = currentlyRunning.isEmbeddedLaunch
    ? text.updatesSourceEmbedded
    : `${text.updatesSourceOta}${currentlyRunning.updateId ? ` (${currentlyRunning.updateId.slice(0, 8)})` : ''}`;
  const errorMessage = actionError ?? checkError?.message ?? downloadError?.message ?? null;

  const checkForUpdates = async () => {
    if (isBusy) {
      return;
    }
    setActionLoading(true);
    setUpToDate(false);
    setActionError(null);
    try {
      const result = await Updates.checkForUpdateAsync();
      if (result.isAvailable) {
        await Updates.fetchUpdateAsync();
      } else {
        setUpToDate(true);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : text.updatesCheckError);
    } finally {
      setActionLoading(false);
    }
  };

  const restartToApply = async () => {
    if (isBusy) {
      return;
    }
    setActionLoading(true);
    setActionError(null);
    try {
      await Updates.reloadAsync();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : text.updatesCheckError);
      setActionLoading(false);
    }
  };

  return (
    <>
      <View style={[styles.metaBox, { backgroundColor: theme.backgroundSelected }]}>
        <MetadataRow label={text.updatesVersionLabel} value={appVersion} />
        <MetadataRow label={text.updatesChannelLabel} value={Updates.channel || '—'} />
        <MetadataRow label={text.updatesSourceLabel} value={sourceValue} />
      </View>

      {isUpdatePending ? (
        <Text accessibilityLiveRegion="polite" style={[styles.statusMessage, { color: theme.primary }]}>
          {text.updatesReadyMessage}
        </Text>
      ) : upToDate ? (
        <Text accessibilityLiveRegion="polite" style={[styles.statusMessage, { color: theme.primary }]}>
          {text.updatesUpToDate}
        </Text>
      ) : null}

      {errorMessage ? (
        <Text accessibilityRole="alert" style={[styles.errorMessage, { color: theme.error }]}>
          {text.updatesCheckError} {errorMessage}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        disabled={isBusy}
        onPress={() => void (isUpdatePending ? restartToApply() : checkForUpdates())}
        style={({ pressed }) => [
          styles.actionButton,
          { backgroundColor: theme.primary, borderColor: theme.primary },
          isBusy && styles.disabled,
          pressed && styles.pressed,
        ]}>
        {isBusy ? (
          <ActivityIndicator color={theme.onPrimary} size="small" />
        ) : (
          <Text style={[styles.actionButtonText, { color: theme.onPrimary }]}>
            {isUpdatePending ? text.updatesRestartButton : text.updatesCheckButton}
          </Text>
        )}
      </Pressable>
    </>
  );
}

function MetadataRow({ label, value }: { label: string; value: string }) {
  const theme = useTheme();

  return (
    <View style={styles.metaRow}>
      <Text style={[styles.metaLabel, { color: theme.textSecondary }]}>{label}</Text>
      <Text style={[styles.metaValue, { color: theme.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 22, padding: 17, marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  description: { fontSize: 14, lineHeight: 20, marginTop: 5 },
  metaBox: { borderRadius: 15, padding: 12, marginTop: 15, gap: 6 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  metaLabel: { fontSize: 13 },
  metaValue: { fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  disabledNote: { fontSize: 13, lineHeight: 19, marginTop: 12 },
  statusMessage: { fontSize: 13, lineHeight: 19, marginTop: 12, fontWeight: '600' },
  errorMessage: { fontSize: 13, lineHeight: 19, marginTop: 12 },
  actionButton: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 14,
  },
  actionButtonText: { fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
