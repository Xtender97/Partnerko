import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSQLiteContext } from 'expo-sqlite';

import { AppUpdatesCard } from '@/components/app-updates-card';
import { NotificationsCard } from '@/components/notifications-card';
import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import type { Language } from '@/constants/translations';
import {
  deleteDriveConnection,
  getDriveConnection,
  getProfileName,
  getTasks,
  saveDriveConnection,
  saveProfileName,
  type DriveConnection,
} from '@/storage/database';
import { deriveDisplayNameFromEmail } from '@/utils/author';
import { reconcileTaskReminders } from '@/services/notifications';
import {
  createSharedShoppingList,
  isGoogleDriveConfigured,
  joinSharedShoppingList,
  joinSharedShoppingListFromDrivePicker,
  shareSharedShoppingList,
  signOutFromGoogleDrive,
} from '@/services/google-drive';

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { language, text, changeLanguage, hasPreferenceError } = useAppPreferences();
  const [isSavingLanguage, setIsSavingLanguage] = useState(false);
  const [driveConnection, setDriveConnection] = useState<DriveConnection | null>(null);
  const [partnerEmail, setPartnerEmail] = useState('');
  const [sharedFileInput, setSharedFileInput] = useState('');
  const [driveAction, setDriveAction] = useState<'create' | 'join' | 'share' | 'disconnect' | null>(
    null,
  );
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveMessage, setDriveMessage] = useState<string | null>(null);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [isSavingProfileName, setIsSavingProfileName] = useState(false);
  const [profileNameMessage, setProfileNameMessage] = useState<string | null>(null);
  const [profileNameError, setProfileNameError] = useState<string | null>(null);
  const driveConfigured = isGoogleDriveConfigured();

  useEffect(() => {
    let active = true;
    Promise.all([getDriveConnection(db), getProfileName(db)])
      .then(([connection, profileName]) => {
        if (active) {
          setDriveConnection(connection);
          setProfileNameInput(profileName ?? '');
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to load settings.', error);
        if (active) {
          setDriveError(text.driveLoadError);
        }
      });

    return () => {
      active = false;
    };
  }, [db, text.driveLoadError]);

  const selectLanguage = async (nextLanguage: Language) => {
    if (nextLanguage === language || isSavingLanguage) {
      return;
    }
    setIsSavingLanguage(true);
    try {
      await changeLanguage(nextLanguage);
      void getTasks(db)
        .then((tasks) => reconcileTaskReminders(tasks, nextLanguage))
        .catch(() => {});
    } finally {
      setIsSavingLanguage(false);
    }
  };

  const handleSaveProfileName = async () => {
    if (isSavingProfileName) {
      return;
    }

    setIsSavingProfileName(true);
    setProfileNameError(null);
    setProfileNameMessage(null);
    try {
      const saved = await saveProfileName(db, profileNameInput);
      setProfileNameInput(saved ?? '');
      setProfileNameMessage(text.profileNameSavedMessage);
    } catch (error) {
      console.error('Failed to save profile name.', error);
      setProfileNameError(text.profileNameSaveError);
    } finally {
      setIsSavingProfileName(false);
    }
  };

  const derivedEmailPlaceholder = driveConnection?.accountEmail
    ? deriveDisplayNameFromEmail(driveConnection.accountEmail)
    : null;

  const runDriveAction = async (
    action: 'create' | 'join' | 'share' | 'disconnect',
    run: () => Promise<void>,
  ) => {
    if (driveAction) {
      return;
    }

    setDriveAction(action);
    setDriveError(null);
    setDriveMessage(null);
    try {
      await run();
    } catch (error) {
      console.error(`Google Drive ${action} action failed.`, error);
      setDriveError(error instanceof Error ? error.message : text.driveActionError);
    } finally {
      setDriveAction(null);
    }
  };

  const createSharedFile = () =>
    runDriveAction('create', async () => {
      const connection = await createSharedShoppingList();
      await saveDriveConnection(db, connection);
      setDriveConnection(connection);
      setDriveMessage(text.driveCreatedMessage);
    });

  const joinSharedFile = () =>
    runDriveAction('join', async () => {
      const connection =
        Platform.OS === 'android'
          ? await joinSharedShoppingListFromDrivePicker()
          : await joinSharedShoppingList(sharedFileInput);
      await saveDriveConnection(db, connection);
      setDriveConnection(connection);
      setSharedFileInput('');
      setDriveMessage(text.driveJoinedMessage);
    });

  const shareWithPartner = () => {
    if (!driveConnection) {
      return;
    }
    return runDriveAction('share', async () => {
      await shareSharedShoppingList(driveConnection.fileId, partnerEmail);
      setDriveMessage(text.driveSharedMessage);
    });
  };

  const disconnectDrive = () =>
    runDriveAction('disconnect', async () => {
      await signOutFromGoogleDrive();
      await deleteDriveConnection(db);
      setDriveConnection(null);
      setPartnerEmail('');
      setDriveMessage(text.driveDisconnectedMessage);
    });

  return (
    <SafeAreaView
      style={StyleSheet.flatten([styles.safeArea, { backgroundColor: theme.background }])}
      edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[styles.brand, { color: theme.primary }]}>{text.brand}</Text>
        <Text style={[styles.title, { color: theme.text }]}>{text.settingsTitle}</Text>

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>{text.languageTitle}</Text>
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            {text.languageSubtitle}
          </Text>
          <View style={styles.languageOptions}>
            <LanguageOption
              label={text.languageSerbian}
              selected={language === 'sr'}
              onPress={() => void selectLanguage('sr')}
            />
            <LanguageOption
              label={text.languageEnglish}
              selected={language === 'en'}
              onPress={() => void selectLanguage('en')}
            />
          </View>
          {hasPreferenceError ? (
            <Text style={[styles.inlineError, { color: theme.error }]}>{text.preferenceError}</Text>
          ) : null}
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>{text.profileNameTitle}</Text>
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            {text.profileNameSubtitle}
          </Text>
          <TextInput
            accessibilityLabel={text.profileNameTitle}
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={40}
            onChangeText={(value) => {
              setProfileNameInput(value);
              setProfileNameMessage(null);
              setProfileNameError(null);
            }}
            onSubmitEditing={() => void handleSaveProfileName()}
            placeholder={derivedEmailPlaceholder ?? text.profileNamePlaceholder}
            placeholderTextColor={theme.textMuted}
            returnKeyType="done"
            style={[
              styles.driveInput,
              { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
            ]}
            value={profileNameInput}
          />
          {profileNameError ? (
            <Text accessibilityRole="alert" style={[styles.inlineError, { color: theme.error }]}>
              {profileNameError}
            </Text>
          ) : null}
          {profileNameMessage ? (
            <Text accessibilityLiveRegion="polite" style={[styles.inlineMessage, { color: theme.primary }]}>
              {profileNameMessage}
            </Text>
          ) : null}
          <DriveButton
            disabled={isSavingProfileName}
            label={text.profileNameSaveButton}
            loading={isSavingProfileName}
            onPress={() => void handleSaveProfileName()}
          />
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.syncHeading}>
            <View style={[styles.syncIcon, { backgroundColor: theme.backgroundSelected }]}>
              <Text style={[styles.syncIconText, { color: theme.primary }]}>↗</Text>
            </View>
            <View style={styles.syncCopy}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>{text.driveTitle}</Text>
              <Text
                style={[
                  styles.status,
                  { color: driveConnection ? theme.primary : theme.accent },
                ]}>
                {driveConnection ? text.driveConnectedAccount : text.driveStatus}
              </Text>
            </View>
          </View>
          <Text style={[styles.description, styles.driveDescription, { color: theme.textSecondary }]}>
            {driveConnection ? text.driveConnectionDescription : text.driveDescription}
          </Text>
          {driveConnection ? (
            <View style={[styles.connectionNote, { backgroundColor: theme.backgroundSelected }]}>
              <Text style={[styles.localTitle, { color: theme.primary }]}>
                {driveConnection.accountEmail}
              </Text>
              <Text selectable style={[styles.fileId, { color: theme.textSecondary }]}>
                {driveConnection.webViewLink}
              </Text>
            </View>
          ) : null}
          {driveError ? (
            <Text accessibilityRole="alert" style={[styles.inlineError, { color: theme.error }]}>
              {text.driveActionError} {driveError}
            </Text>
          ) : null}
          {driveMessage ? (
            <Text accessibilityLiveRegion="polite" style={[styles.inlineMessage, { color: theme.primary }]}>
              {driveMessage}
            </Text>
          ) : null}
          <Text style={[styles.developmentNote, { color: theme.accent }]}>
            {text.driveDevelopmentBuildNote}
          </Text>
          <View style={[styles.localNote, { backgroundColor: theme.backgroundSelected }]}>
            <Text style={[styles.localTitle, { color: theme.primary }]}>{text.localTitle}</Text>
            <Text style={[styles.localDescription, { color: theme.textSecondary }]}>
              {text.localDescription}
            </Text>
          </View>
          <Text style={[styles.requirementsTitle, { color: theme.text }]}>{text.driveSetupTitle}</Text>
          <SetupStep number="1" text={text.driveSetupStepOne} />
          <SetupStep number="2" text={text.driveSetupStepTwo} />
          <SetupStep number="3" text={text.driveSetupStepThree} />
          <SetupStep number="4" text={text.driveSetupStepFour} />

          {!driveConnection ? (
            <>
              <View style={styles.driveActionGroup}>
                <Text style={[styles.actionTitle, { color: theme.text }]}>{text.driveCreateTitle}</Text>
                <Text style={[styles.description, { color: theme.textSecondary }]}>
                  {text.driveCreateDescription}
                </Text>
                <DriveButton
                  label={text.driveCreateButton}
                  loading={driveAction === 'create'}
                  disabled={!driveConfigured || driveAction !== null}
                  onPress={() => void createSharedFile()}
                />
              </View>

              <View style={styles.driveActionGroup}>
                <Text style={[styles.actionTitle, { color: theme.text }]}>{text.driveJoinTitle}</Text>
                <Text style={[styles.description, { color: theme.textSecondary }]}>
                  {Platform.OS === 'android'
                    ? text.drivePickFileDescription
                    : text.driveJoinDescription}
                </Text>
                {Platform.OS === 'android' ? (
                  <DriveButton
                    label={text.drivePickFileButton}
                    loading={driveAction === 'join'}
                    disabled={!driveConfigured || driveAction !== null}
                    onPress={() => void joinSharedFile()}
                  />
                ) : (
                  <>
                    <TextInput
                      accessibilityLabel={text.driveFilePlaceholder}
                      autoCapitalize="none"
                      autoCorrect={false}
                      onChangeText={setSharedFileInput}
                      placeholder={text.driveFilePlaceholder}
                      placeholderTextColor={theme.textMuted}
                      style={[
                        styles.driveInput,
                        { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
                      ]}
                      value={sharedFileInput}
                    />
                    <DriveButton
                      label={text.driveJoinButton}
                      loading={driveAction === 'join'}
                      disabled={!driveConfigured || !sharedFileInput.trim() || driveAction !== null}
                      onPress={() => void joinSharedFile()}
                    />
                  </>
                )}
              </View>
            </>
          ) : (
            <>
              <View style={styles.driveActionGroup}>
                <TextInput
                  accessibilityLabel={text.drivePartnerEmailPlaceholder}
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  keyboardType="email-address"
                  onChangeText={setPartnerEmail}
                  placeholder={text.drivePartnerEmailPlaceholder}
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.driveInput,
                    { backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
                  ]}
                  value={partnerEmail}
                />
                <DriveButton
                  label={text.driveShareButton}
                  loading={driveAction === 'share'}
                  disabled={!partnerEmail.trim() || driveAction !== null}
                  onPress={() => void shareWithPartner()}
                />
              </View>
              <DriveButton
                label={text.driveDisconnectButton}
                loading={driveAction === 'disconnect'}
                disabled={driveAction !== null}
                onPress={() => void disconnectDrive()}
                secondary
              />
            </>
          )}
        </View>

        <NotificationsCard />

        <AppUpdatesCard />
      </ScrollView>
    </SafeAreaView>
  );
}

function DriveButton({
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
        styles.driveButton,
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
        <Text style={[styles.driveButtonText, { color: secondary ? theme.primary : theme.onPrimary }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

interface LanguageOptionProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

function LanguageOption({ label, selected, onPress }: LanguageOptionProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.languageOption,
        {
          backgroundColor: selected ? theme.backgroundSelected : theme.background,
          borderColor: selected ? theme.primary : theme.border,
        },
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.languageLabel, { color: selected ? theme.primary : theme.text }]}>
        {label}
      </Text>
      {selected ? <Text style={[styles.selectedMark, { color: theme.primary }]}>✓</Text> : null}
    </Pressable>
  );
}

function SetupStep({ number, text }: { number: string; text: string }) {
  const theme = useTheme();

  return (
    <View style={styles.setupStep}>
      <View style={[styles.stepNumber, { backgroundColor: theme.backgroundSelected }]}>
        <Text style={[styles.stepNumberText, { color: theme.primary }]}>{number}</Text>
      </View>
      <Text style={[styles.stepText, { color: theme.textSecondary }]}>{text}</Text>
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
    paddingTop: 19,
    paddingBottom: 120,
  },
  brand: { fontSize: 11, letterSpacing: 1.5, fontWeight: '800', marginBottom: 7 },
  title: { fontSize: 30, lineHeight: 38, fontWeight: '700', marginBottom: 22 },
  card: { borderWidth: 1, borderRadius: 22, padding: 17, marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  description: { fontSize: 14, lineHeight: 20, marginTop: 5 },
  languageOptions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  languageOption: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  languageLabel: { fontSize: 14, fontWeight: '600' },
  selectedMark: { fontSize: 14, fontWeight: '800' },
  inlineError: { marginTop: 12, fontSize: 13 },
  syncHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  syncIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  syncIconText: { fontSize: 22, fontWeight: '700' },
  syncCopy: { flex: 1, gap: 3 },
  status: { fontSize: 12, fontWeight: '600' },
  driveDescription: { marginTop: 14 },
  developmentNote: { fontSize: 13, lineHeight: 19, marginTop: 13, fontWeight: '600' },
  connectionNote: { borderRadius: 15, padding: 12, marginTop: 15, gap: 7 },
  fileId: { fontSize: 12, lineHeight: 17 },
  localNote: { borderRadius: 15, padding: 12, marginTop: 15 },
  localTitle: { fontSize: 13, fontWeight: '700', marginBottom: 3 },
  localDescription: { fontSize: 13, lineHeight: 18 },
  requirementsTitle: { fontSize: 14, fontWeight: '700', marginTop: 19, marginBottom: 11 },
  setupStep: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  stepNumber: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  stepNumberText: { fontSize: 12, fontWeight: '700' },
  stepText: { flex: 1, fontSize: 13, lineHeight: 19, paddingTop: 1 },
  driveActionGroup: { marginTop: 18 },
  actionTitle: { fontSize: 14, fontWeight: '700' },
  driveInput: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 13,
    marginTop: 12,
    fontSize: 14,
  },
  driveButton: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 12,
  },
  driveButtonText: { fontSize: 14, fontWeight: '700' },
  inlineMessage: { marginTop: 12, fontSize: 13, lineHeight: 19 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
