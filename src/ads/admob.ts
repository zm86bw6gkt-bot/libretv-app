import mobileAds, { AdEventType, InterstitialAd } from "react-native-google-mobile-ads";

import { ADMOB_CONFIG, ADS_ENABLED } from "@/config";

/** SDK 初始化 / 单次加载的超时兜底 */
const SDK_TIMEOUT_MS = 20_000;
/** 插屏展示的超时兜底（用户可能长时间不关广告，超时只是不再等它） */
const SHOW_TIMEOUT_MS = 90_000;
/** 插屏投放节流：两次展示最小间隔（过密会被 AdMob 判为无效流量） */
const MIN_INTERVAL_MS = 3 * 60_000;
/** 插屏投放节流：单次会话最多展示次数 */
const MAX_PER_SESSION = 5;

let adsReady = false;
let interstitial: InterstitialAd | null = null;
let loading = false;
let loaded = false;
let lastShownAt = 0;
let shownThisSession = 0;
let waiters: ((ok: boolean) => void)[] = [];

function settleWaiters(ok: boolean) {
  const list = waiters;
  waiters = [];
  list.forEach((fn) => fn(ok));
}

function waitForLoad(timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    waiters.push(finish);
    setTimeout(() => finish(false), timeoutMs);
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: T | null) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    setTimeout(() => finish(null), timeoutMs);
    promise.then(
      (value) => finish(value),
      () => finish(null),
    );
  });
}

function createInterstitial(): InterstitialAd {
  if (interstitial) return interstitial;
  const ad = InterstitialAd.createForAdRequest(ADMOB_CONFIG.interstitialUnitId, {
    requestNonPersonalizedAdsOnly: true,
  });
  ad.addAdEventListener(AdEventType.LOADED, () => {
    loading = false;
    loaded = true;
    settleWaiters(true);
  });
  ad.addAdEventListener(AdEventType.ERROR, (error: Error) => {
    loading = false;
    loaded = false;
    console.warn("[ads] 插屏加载失败", error.message);
    settleWaiters(false);
  });
  // 关闭后这张插屏即失效，重新预加载下一张
  ad.addAdEventListener(AdEventType.CLOSED, () => {
    loaded = false;
    interstitial = null;
    void preloadInterstitial();
  });
  interstitial = ad;
  return ad;
}

/**
 * App 启动时调用一次。凭证为占位值（ADS_ENABLED=false）时全程静默 no-op，
 * 业务不阻塞；真实凭证填入后自动初始化并预加载插屏。
 */
export async function initAdmob(): Promise<boolean> {
  if (!ADS_ENABLED) {
    console.log("[ads] 凭证为占位值，跳过广告初始化");
    return false;
  }
  if (adsReady) return true;

  const result = await withTimeout(mobileAds().initialize(), SDK_TIMEOUT_MS);
  if (!result) {
    console.warn("[ads] AdMob 初始化未成功");
    return false;
  }
  adsReady = true;
  console.log("[ads] AdMob 初始化完成");
  void preloadInterstitial();
  return true;
}

/** 预加载插屏，结果仅记日志，失败不影响业务 */
export async function preloadInterstitial(): Promise<boolean> {
  if (!adsReady || loading || loaded) return loaded;
  let ad: InterstitialAd;
  try {
    ad = createInterstitial();
  } catch (e) {
    console.warn("[ads] 创建插屏失败", e);
    return false;
  }
  loading = true;
  const pending = waitForLoad(SDK_TIMEOUT_MS);
  try {
    ad.load();
  } catch (e) {
    loading = false;
    console.warn("[ads] 插屏预加载异常", e);
    return false;
  }
  const ok = await pending;
  if (!ok) {
    loading = false;
    console.log("[ads] 插屏预加载未成功");
  }
  return ok;
}

/**
 * 播放关闭时调用。节流：距上次展示 ≥3min 且整会话最多 5 次；
 * 未就绪 / 未预加载成功 / 展示失败一律静默返回，不阻塞页面。
 */
export async function maybeShowInterstitial(): Promise<void> {
  if (!ADS_ENABLED || !adsReady || !loaded) return;
  const now = Date.now();
  if (shownThisSession >= MAX_PER_SESSION) return;
  if (now - lastShownAt < MIN_INTERVAL_MS) return;

  const ad = interstitial;
  if (!ad) return;
  loaded = false;
  const shown = await withTimeout(ad.show().then(() => true), SHOW_TIMEOUT_MS);
  if (!shown) {
    console.warn("[ads] 插屏展示失败，丢弃这张并重新预加载");
    interstitial = null;
    void preloadInterstitial();
    return;
  }
  lastShownAt = Date.now();
  shownThisSession += 1;
}
