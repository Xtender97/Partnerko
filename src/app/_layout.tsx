import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import AppTabs from '@/components/app-tabs';
import { AppPreferencesProvider } from '@/providers/app-preferences-provider';
import { SyncProvider } from '@/providers/sync-provider';
import { configureNotificationHandler } from '@/services/notifications';
import { initializeDatabase } from '@/storage/database';

configureNotificationHandler();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <SQLiteProvider databaseName="partnerko.db" onInit={initializeDatabase}>
        <AppPreferencesProvider>
          <SyncProvider>
            <AppTabs />
          </SyncProvider>
        </AppPreferencesProvider>
      </SQLiteProvider>
    </ThemeProvider>
  );
}
