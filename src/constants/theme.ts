/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#26352B',
    background: '#F5F2E9',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E7EEE5',
    textSecondary: '#69766B',
    textMuted: '#9AA39A',
    primary: '#42674F',
    onPrimary: '#FFFFFF',
    accent: '#B86E52',
    border: '#E7E5DC',
    borderStrong: '#B9C4B8',
    surface: '#FFFFFF',
    error: '#9F443D',
    errorSurface: '#F8E9E5',
  },
  dark: {
    text: '#F2F1E9',
    background: '#18211B',
    backgroundElement: '#232F26',
    backgroundSelected: '#2D4133',
    textSecondary: '#B4C0B5',
    textMuted: '#7F9182',
    primary: '#A8C6A8',
    onPrimary: '#1C2A20',
    accent: '#E5A084',
    border: '#354338',
    borderStrong: '#657969',
    surface: '#202B23',
    error: '#F0A69B',
    errorSurface: '#422F2C',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
