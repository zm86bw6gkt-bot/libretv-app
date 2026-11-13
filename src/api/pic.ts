/**
 * 图片请求 source 构造。
 *
 * 采集站（MacCMS）返回的 vod_pic 多挂在第三方图床上，常见三类拦截：
 * 1. http:// 明文地址 —— iOS ATS / 部分安卓厂商网络会拦（ATS 已在 app.json 豁免）；
 * 2. Referer / User-Agent 校验 —— 非浏览器请求返回 403 或 1px 假图；
 * 3. HTTPS 握手直接被断开（SSLHandshakeException: connection closed）——
 *    图床 CDN 拒绝非浏览器直连，只能经图片代理中转。
 *
 * expo-image 支持自定义 headers，这里统一带上浏览器 UA 和来源站 Referer，
 * 模拟从站点页面直接打开图片的行为，绕过基础防盗链；
 * 直连失败时由 VodImage 自动降级到代理源（proxiedSource）。
 */

import type { ImageSource } from "expo-image";

import { IMAGE_PROXY_BASE } from "@/config";

const BROWSER_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

/** 从任意 URL 提取 host（无协议容错），失败返回 undefined */
function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host;
  } catch {
    try {
      return new URL(`https://${url}`).host;
    } catch {
      return undefined;
    }
  }
}

export type PicSource = ImageSource | number;

/** 演示数据的内置封面（asset: 协议），require 必须静态声明 */
const DEMO_POSTERS: Record<string, number> = {
  "asset:demo-bunny": require("@/assets/images/demo/bunny.jpg"),
  "asset:demo-sintel": require("@/assets/images/demo/sintel.jpg"),
  "asset:demo-tears": require("@/assets/images/demo/tears.jpg"),
  "asset:demo-bipbop": require("@/assets/images/demo/bipbop.jpg"),
};

/**
 * 构造图片 source。优先用传入的 referer 域名，否则退回图片自身的域名
 * （很多图床只要求 Referer 与图片同域即可）。
 */
export function picSource(pic: string, refererDomain?: string): PicSource {
  const bundled = DEMO_POSTERS[pic];
  if (bundled) return bundled;
  const host = refererDomain ?? hostOf(pic);
  return {
    uri: pic,
    headers: {
      "User-Agent": BROWSER_UA,
      ...(host ? { Referer: `https://${host}/` } : {}),
    },
  };
}

/**
 * https 握手失败后的降级：把 https 换成 http 重取。
 * 大量 CMS 封面被批量加上了 https 前缀，但图床实际只提供 http 服务，
 * 此时 TLS 握手必然失败（connection closed）；明文在双端均已放行。
 */
export function httpFallbackSource(pic: string, refererDomain?: string): PicSource {
  const bundled = DEMO_POSTERS[pic];
  if (bundled) return bundled;
  const host = refererDomain ?? hostOf(pic);
  return {
    uri: pic.replace(/^https:\/\//i, "http://"),
    headers: {
      "User-Agent": BROWSER_UA,
      ...(host ? { Referer: `https://${host}/` } : {}),
    },
  };
}

/**
 * 经图片代理取图（wsrv 协议：https 源加 ssl: 前缀，http 源去掉协议即可）。
 * 代理服务端会以正常浏览器身份回源，可绕过 TLS 指纹拦截与 Referer 防盗链。
 */
export function proxiedSource(pic: string): PicSource {
  const bundled = DEMO_POSTERS[pic];
  if (bundled) return bundled;
  const isHttps = /^https:\/\//i.test(pic);
  const bare = pic.replace(/^https?:\/\//i, "");
  return {
    uri: `${IMAGE_PROXY_BASE}${encodeURIComponent((isHttps ? "ssl:" : "") + bare)}`,
    headers: { "User-Agent": BROWSER_UA },
  };
}
