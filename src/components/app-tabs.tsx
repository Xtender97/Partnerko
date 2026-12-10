import * as Haptics from 'expo-haptics';
import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';

type ThemePalette = (typeof Colors)['light'] | (typeof Colors)['dark'];
type SymbolName = ComponentProps<typeof SymbolView>['name'];

interface FloatingTabButtonProps extends Omit<TabTriggerSlotProps, 'ref'> {
  ref?: ComponentProps<typeof Pressable>['ref'];
  label: string;
  icon: SymbolName;
  colors: ThemePalette;
}

function FloatingTabButton({
  label,
  icon,
  colors,
  isFocused,
  onPress,
  style,
  ...slotProps
}: FloatingTabButtonProps) {
  const active = Boolean(isFocused);
  const tintColor = active ? colors.primary : colors.textSecondary;

  return (
    <Pressable
      {...slotProps}
      accessibilityLabel={label}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={(event) => {
        if (Platform.OS !== 'web' && !active) {
          void Haptics.selectionAsync().catch(() => {});
        }
        onPress?.(event);
      }}
      style={(pressableState) => [
        typeof style === 'function' ? style(pressableState) : style,
        styles.tabButton,
        { backgroundColor: active ? colors.backgroundSelected : 'transparent' },
        pressableState.pressed && styles.tabPressed,
      ]}>
      <SymbolView name={icon} size={20} tintColor={tintColor} />
      <Text
        numberOfLines={1}
        style={[
          styles.tabLabel,
          { color: tintColor, fontWeight: active ? '700' : '600' },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function AppTabs() {
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { text } = useAppPreferences();
  const insets = useSafeAreaInsets();

  return (
    <Tabs style={styles.root}>
      <TabSlot style={styles.slot} />

      <TabList asChild>
        <View
          style={StyleSheet.flatten([
            styles.floatingBar,
            {
              bottom: Math.max(insets.bottom, 10) + 10,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              shadowOpacity: isDark ? 0.35 : 0.12,
            },
          ])}>
          <TabTrigger asChild href="/" name="index">
            <FloatingTabButton
              colors={colors}
              icon={{ ios: 'basket', android: 'shopping_basket', web: 'shopping_basket' }}
              label={text.navShopping}
            />
          </TabTrigger>

          <TabTrigger asChild href="/tasks" name="tasks">
            <FloatingTabButton
              colors={colors}
              icon={{ ios: 'checklist', android: 'checklist', web: 'checklist' }}
              label={text.navTasks}
            />
          </TabTrigger>

          <TabTrigger asChild href="/spending" name="spending">
            <FloatingTabButton
              colors={colors}
              icon={{
                ios: 'creditcard',
                android: 'account_balance_wallet',
                web: 'account_balance_wallet',
              }}
              label={text.navSpending}
            />
          </TabTrigger>

          <TabTrigger asChild href="/settings" name="settings">
            <FloatingTabButton
              colors={colors}
              icon={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
              label={text.navSettings}
            />
          </TabTrigger>
        </View>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  slot: { flex: 1 },
  floatingBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 6,
    borderRadius: 28,
    borderWidth: 1,
    shadowColor: '#1D2A20',
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 20,
    elevation: 10,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'column',
    minHeight: 52,
    borderRadius: 22,
    paddingVertical: 7,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
  tabPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.96 }],
  },
});
