/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

export const Colors = {
  light: {
    text: '#000000',
    background: '#ffffff',
    backgroundElement: '#F0F0F3',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#60646C',
    border: '#E3E5EA',
    elevated: '#ffffff',
  },
  dark: {
    text: '#F2F4F8',
    background: '#08090C',
    backgroundElement: '#14161C',
    backgroundSelected: '#23262F',
    textSecondary: '#8B919C',
    border: 'rgba(255,255,255,0.08)',
    elevated: '#0E1015',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/** 品牌强调色：蓝紫（应用为暗色单主题，选中/播放/高亮统一用它） */
export const Accent = {
  start: '#4E7BFF',
  end: '#9B5CFF',
  /** 纯色兜底（不支持渐变的场景，如光标、稀疏描边） */
  solid: '#5E7CFF',
  /** 强调色的低透明度底（选中态浅底、标签底） */
  soft: 'rgba(94,124,255,0.16)',
} as const;

export const Gradients = {
  /** 主渐变：按钮、选中 chips */
  primary: [Accent.start, Accent.end] as const,
  /** 顶部氛围光晕 */
  glow: ['rgba(78,123,255,0.30)', 'rgba(155,92,255,0.10)', 'rgba(8,9,12,0)'] as const,
  /** 海报底部压暗，保证叠加文字可读 */
  posterFade: ['rgba(0,0,0,0)', 'rgba(0,0,0,0.88)'] as const,
  /** 详情页头图到页面底色的过渡 */
  heroFade: ['rgba(8,9,12,0.20)', 'rgba(8,9,12,0.65)', '#08090C'] as const,
} as const;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;
