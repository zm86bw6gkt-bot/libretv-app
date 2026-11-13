import { initAdmob } from '@/ads/admob';
import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { Colors } from '@/constants/theme';
import { ensureDemoData } from '@/db/demo';
import { LocaleProvider } from '@/i18n/provider';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colors = Colors.dark;

  useEffect(() => {
    void initAdmob();
    // 演示站数据预置进 SQLite（幂等，失败静默）
    void ensureDemoData();
  }, []);

  return (
    <ThemeProvider value={DarkTheme}>
      <LocaleProvider>
        <StatusBar style="light" />
        <AnimatedSplashOverlay />
        {/* 不锁方向：xq.md 要求播放器支持竖屏视频，方向由播放浮层按视频尺寸决定 */}
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        />
      </LocaleProvider>
    </ThemeProvider>
  );
}
