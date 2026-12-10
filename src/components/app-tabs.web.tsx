import { Tabs, TabList, TabTrigger, TabSlot } from 'expo-router/ui';
import { SymbolView } from 'expo-symbols';
import { useColorScheme, View, StyleSheet, Text } from 'react-native';

import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';

export default function AppTabs() {
  const { text } = useAppPreferences();
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  return (
    <Tabs>
      <TabSlot style={{ height: '100%' }} />
      <TabList asChild>
        <View
          style={StyleSheet.flatten([
            styles.tabListContainer,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ])}>
          <Text style={[styles.brandText, { color: theme.primary }]}>Partnerko</Text>
          <TabTrigger name="index" href="/" style={styles.tabTrigger}>
            <SymbolView
              name={{ ios: 'basket', android: 'shopping_basket', web: 'shopping_basket' }}
              size={18}
              tintColor={theme.primary}
            />
            <Text style={[styles.tabLabel, { color: theme.primary }]}>{text.navShopping}</Text>
          </TabTrigger>
          <TabTrigger name="tasks" href="/tasks" style={styles.tabTrigger}>
            <SymbolView
              name={{ ios: 'checklist', android: 'checklist', web: 'checklist' }}
              size={18}
              tintColor={theme.textSecondary}
            />
            <Text style={[styles.tabLabel, { color: theme.textSecondary }]}>{text.navTasks}</Text>
          </TabTrigger>
          <TabTrigger name="spending" href="/spending" style={styles.tabTrigger}>
            <SymbolView
              name={{ ios: 'creditcard', android: 'account_balance_wallet', web: 'account_balance_wallet' }}
              size={18}
              tintColor={theme.textSecondary}
            />
            <Text style={[styles.tabLabel, { color: theme.textSecondary }]}>{text.navSpending}</Text>
          </TabTrigger>
          <TabTrigger name="settings" href="/settings" style={styles.tabTrigger}>
            <SymbolView
              name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
              size={18}
              tintColor={theme.textSecondary}
            />
            <Text style={[styles.tabLabel, { color: theme.textSecondary }]}>{text.navSettings}</Text>
          </TabTrigger>
        </View>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabListContainer: {
    position: 'absolute',
    bottom: 14,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 24,
    paddingVertical: 7,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    shadowColor: '#1D2A20',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  brandText: { marginRight: 'auto', marginLeft: 8, fontSize: 13, fontWeight: '800' },
  tabTrigger: {
    minWidth: 88,
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
    paddingHorizontal: 10,
  },
  tabLabel: { fontSize: 12, fontWeight: '600' },
});
