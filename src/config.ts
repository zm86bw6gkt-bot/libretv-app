/**
 * 全局配置。
 *
 * 仓库里所有第三方服务凭证都是占位值：留空不影响播放，只关闭对应的可选能力。
 * 想开广告 / 短链，按下面对应注释换成自己的凭证即可。
 */

/**
 * 图片代理（public instance：https://images.weserv.nl）。
 * 部分 CMS 图床对 App 直连的 HTTPS 握手直接断开（SSLHandshakeException: connection
 * closed），或按 Referer/UA 防盗链返回 403；直连失败后经代理重取可救回。
 * 建议换成自建反代域名以保证稳定性与速率。
 */
export const IMAGE_PROXY_BASE = "https://wsrv.nl/?url=";

/**
 * 分享链接指向的站点原点（示例值）。
 * 换成你自己的落地页域名才能在分享卡片里打开正确地址。
 */
export const SHARE_ORIGIN = "https://example.com";

/**
 * 分享短链服务（可选），留空即关闭：分享自动回退为完整长链。
 * 接口需接受 POST { url } 并返回短链，客户端会带 X-API-Key 请求头。
 */
export const SHORTLINK_API_URL = "";
export const SHORTLINK_API_KEY = "";

/** true = 使用 Google 官方测试插屏单元（默认；不产生真实展示，也不会影响账号） */
export const USE_TEST_ADS = true;

/** 真实广告单元：https://apps.admob.com 创建应用与广告单元后填入 */
const REAL_ADS = {
  interstitialUnitId: "ca-app-pub-XXXXXXXX/XXXXXXXX",
};

/**
 * Google 官方测试插屏单元（Android）。写字面量而不是 `TestIds.INTERSTITIAL`：
 * 那个常量要从广告原生库里取，而 config.ts 被 db / api 层到处 import，
 * 没必要为了一个默认开启的调试开关把原生广告模块拴在配置上。
 */
const TEST_INTERSTITIAL_UNIT_ID = "ca-app-pub-3940256099942544/1033173712";

/** 应用 ID 只在 app.json 的插件配置里使用，这里只放广告单元 */
export const ADMOB_CONFIG = {
  interstitialUnitId: USE_TEST_ADS ? TEST_INTERSTITIAL_UNIT_ID : REAL_ADS.interstitialUnitId,
};

const PLACEHOLDER = "XXXXXXXX";

export const isPlaceholder = (v: string) => v.includes(PLACEHOLDER);

/** 广告是否可用（占位时插屏不触发） */
export const ADS_ENABLED = USE_TEST_ADS || !Object.values(ADMOB_CONFIG).some(isPlaceholder);
