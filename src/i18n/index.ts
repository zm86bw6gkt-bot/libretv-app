import AsyncStorage from "@react-native-async-storage/async-storage";
import { getLocales } from "expo-localization";
import { I18n } from "i18n-js";

import { MESSAGES, SUPPORTED_LOCALES, type Locale } from "./locales";

/** 应用内语言覆盖值（用户在「我的」页选择后写入） */
const LOCALE_KEY = "libretv.locale.v1";

/** 系统语言 → 三语之一：zh-TW/zh-HK/zh-MO/zh-Hant 归繁体，其余 zh* 归简体，其它归英文 */
function fromSystem(): Locale {
  try {
    const tag = (getLocales()[0]?.languageTag ?? "en").toLowerCase();
    if (!tag.startsWith("zh")) return "en";
    return /hant|[-_](tw|hk|mo)\b/.test(tag) ? "zh-Hant" : "zh-Hans";
  } catch {
    return "en";
  }
}

function isSupported(value: string | null): value is Locale {
  return value !== null && (SUPPORTED_LOCALES as string[]).includes(value);
}

/** 当前生效语言：首帧先跟系统语言，AsyncStorage 里的用户选择随后由 resolveLocale() 覆盖 */
let current: Locale = fromSystem();

export const i18n = new I18n(MESSAGES);
i18n.enableFallback = true;
i18n.defaultLocale = "en";
// 词条里用 `{n}` 占位（默认规则只认 `%{n}` / `{{n}}`），这里放开成单花括号
i18n.placeholder = /\{([^{}]+)\}/gm;
i18n.locale = current;

/** 当前生效语言（内存值，启动时由 resolveLocale() 定稿） */
export function getLocale(): Locale {
  return current;
}

/** 同步切换内存中的语言（不落盘）；React 侧请用 LocaleProvider.setLocale */
export function applyLocale(locale: Locale): void {
  current = locale;
  i18n.locale = locale;
}

/**
 * 冷启动定稿语言：AsyncStorage 覆盖值优先，否则跟随系统。
 * 由根布局在首帧前调用。
 */
export async function resolveLocale(): Promise<Locale> {
  let stored: string | null = null;
  try {
    stored = await AsyncStorage.getItem(LOCALE_KEY);
  } catch {
    stored = null;
  }
  const next = isSupported(stored) ? stored : fromSystem();
  applyLocale(next);
  return next;
}

/** 切换语言并落盘（失败不影响本次切换） */
export async function persistLocale(locale: Locale): Promise<void> {
  applyLocale(locale);
  try {
    await AsyncStorage.setItem(LOCALE_KEY, locale);
  } catch {
    // 落盘失败只是下次冷启动回到系统语言，不影响当前会话
  }
}

/**
 * 翻译：供非 React 层（api/db/sites 的错误文案）直接调用。
 * 传 locale 可显式指定语言（React 侧由 LocaleProvider 传入当前语言）。
 */
export function t(
  key: string,
  params?: Record<string, string | number>,
  locale?: Locale,
): string {
  return i18n.t(key, locale ? { ...params, locale } : params);
}
