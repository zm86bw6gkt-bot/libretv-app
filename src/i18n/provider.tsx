import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";

import {
  applyLocale,
  getLocale,
  persistLocale,
  resolveLocale,
  t as translate,
} from "./index";
import type { Locale } from "./locales";

export interface Translation {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const LocaleContext = createContext<Translation | null>(null);

/**
 * 持有当前语言；切换时同步 i18n.locale 并触发全树重渲染。
 * 系统语言变更（Android 不重启应用）在回到前台时重新判定。
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(getLocale);
  /**
   * 用户已在本次会话手动选过语言。
   * 之后系统语言 / AsyncStorage 的异步读取都不再覆盖，避免读盘晚于点击时把选择改回去。
   */
  const pickedRef = useRef(false);

  useEffect(() => {
    let alive = true;

    const sync = () => {
      if (pickedRef.current) return;
      void resolveLocale().then((next) => {
        if (alive && !pickedRef.current) setLocaleState(next);
      });
    };

    sync();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });

    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    pickedRef.current = true;
    // 先同步 i18n.locale：本次渲染里各组件的 t() 立刻拿到新文案，不等落盘
    applyLocale(next);
    setLocaleState(next);
    void persistLocale(next);
  }, []);

  /**
   * 关键：t 的标识必须随 locale 变化。
   * 无捕获的箭头函数会被 React Compiler 提升成模块级常量，标识恒定；
   * 而编译器给 `t("key")` 的 memo 缓存正是以 t 的标识为依赖，
   * 于是切语言后组件虽重渲染，取到的仍是旧语言缓存文案（首页列表页即此现象）。
   * 这里让 t 闭包捕获 locale（并显式传给 i18n），标识随语言变化，缓存随之失效。
   */
  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(key, params, locale),
    [locale],
  );

  const value = useMemo<Translation>(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useTranslation(): Translation {
  const value = useContext(LocaleContext);
  if (!value) throw new Error("useTranslation must be used inside LocaleProvider");
  return value;
}
