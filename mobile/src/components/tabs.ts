import type { BottomTabNavigationOptions } from 'expo-router/js-tabs';

export function tabOptions(bottomInset: number): BottomTabNavigationOptions {
  const pad = Math.max(bottomInset, 8);
  return {
    headerShown: false,
    tabBarHideOnKeyboard: true,
    tabBarActiveTintColor: '#4C324B',
    tabBarInactiveTintColor: '#765A72',
    tabBarAllowFontScaling: false,
    tabBarStyle: {
      backgroundColor: '#FFFFFF',
      borderTopColor: 'rgba(138, 108, 134, 0.22)',
      height: 58 + pad,
      paddingBottom: pad,
      paddingTop: 6,
    },
    tabBarLabelStyle: { fontSize: 11, fontFamily: 'Inter_600SemiBold' },
  };
}
