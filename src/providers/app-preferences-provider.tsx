import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { translations, type Language, type Translation } from '@/constants/translations';
import { getSetting, setSetting } from '@/storage/database';
import { useSQLiteContext } from 'expo-sqlite';

interface AppPreferences {
  language: Language;
  text: Translation;
  changeLanguage: (language: Language) => Promise<void>;
  hasPreferenceError: boolean;
}

const AppPreferencesContext = createContext<AppPreferences | null>(null);

export function AppPreferencesProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [language, setLanguage] = useState<Language>('sr');
  const [hasPreferenceError, setHasPreferenceError] = useState(false);

  useEffect(() => {
    let active = true;

    getSetting(db, 'language')
      .then((setting) => {
        if (active && (setting?.value === 'sr' || setting?.value === 'en')) {
          setLanguage(setting.value);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to load app language preference.', error);
        if (active) {
          setHasPreferenceError(true);
        }
      });

    return () => {
      active = false;
    };
  }, [db]);

  const changeLanguage = useCallback(
    async (nextLanguage: Language) => {
      setHasPreferenceError(false);
      try {
        await setSetting(db, 'language', nextLanguage);
        setLanguage(nextLanguage);
      } catch (error) {
        console.error('Failed to save app language preference.', error);
        setHasPreferenceError(true);
      }
    },
    [db],
  );

  const value = useMemo(
    () => ({
      language,
      text: translations[language],
      changeLanguage,
      hasPreferenceError,
    }),
    [changeLanguage, hasPreferenceError, language],
  );

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
}

export function useAppPreferences() {
  const context = useContext(AppPreferencesContext);
  if (!context) {
    throw new Error('useAppPreferences must be used within AppPreferencesProvider.');
  }
  return context;
}
