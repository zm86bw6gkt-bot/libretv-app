/**
 * Learn more about light and dark modes:
 * https://docs.expo.dev/guides/color-schemes/
 */

import { Colors } from '@/constants/theme';

export function useTheme() {
  // 应用为暗色单主题，不跟随系统亮色
  return Colors.dark;
}
