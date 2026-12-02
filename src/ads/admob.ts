/**
 * 广告模块已移除（自用打包 · 无广告版本）。
 *
 * 原实现基于 react-native-google-mobile-ads 展示插屏广告。打包自用时已从
 * app.json 摘掉该插件、从 package.json 摘掉该依赖，本文件只保留与原实现
 * 相同的导出与签名，函数全部为空操作：
 * - 调用方 src/app/_layout.tsx（initAdmob）、
 *   src/components/player-overlay.tsx（maybeShowInterstitial）无需改动；
 * - 没有任何广告 SDK 被打包进来，也不会发起任何广告请求。
 */

/** 原签名：初始化广告 SDK。无广告版本直接返回 false（未启用）。 */
export async function initAdmob(): Promise<boolean> {
  return false;
}

/** 原签名：预加载插屏。无广告版本直接返回 false（无可加载内容）。 */
export async function preloadInterstitial(): Promise<boolean> {
  return false;
}

/** 原签名：在合适时机展示插屏。无广告版本什么都不做。 */
export async function maybeShowInterstitial(): Promise<void> {
  // 无广告：空操作
}
