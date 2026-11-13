/**
 * 分享链接构造（单一事实来源）。
 *
 * 分享出去的是落地页网页，而不是 App 深链：
 * `${SHARE_ORIGIN}/?id=&site_name=&site_url=`
 *
 * 深链形态（`/detail/<id>` 与 `libretv://detail/<id>`）由落地页自己拼，
 * 这里只负责真正发给对方的网页地址，所以没有对应的构造函数。
 *
 * 链接只带影片 id 与站点信息：片名、封面由落地页实时请求 site_url 的 detail 接口获取，
 * 既能把链接压到最短（避免聊天工具截断），也不再把第三方图床地址暴露给链接预览。
 */

import { SHARE_ORIGIN } from "@/config";

/** 站点名上限：只用于接口失败时的兜底展示，太长没有意义 */
const SITE_NAME_MAX_CHARS = 40;
/** 接口基址上限：防止异常数据把链接撑爆 */
const SITE_URL_MAX_CHARS = 512;

export interface ShareTarget {
  /** 影片 id（接口里的 vod_id） */
  id: string;
  /** 站点展示名，如「演示站」或用户自定义名称 */
  siteName: string;
  /** 站点接口基址（含路径，如 https://example.com/api/provide/vod） */
  siteUrl: string;
}

function siteNameOf(name: string): string {
  return Array.from(name.trim()).slice(0, SITE_NAME_MAX_CHARS).join("");
}

function siteUrlOf(url: string): string {
  return url.trim().slice(0, SITE_URL_MAX_CHARS);
}

/** 落地页分享链接（系统分享面板里发的就是这个） */
export function buildShareUrl(target: ShareTarget): string {
  const params = [
    `id=${encodeURIComponent(target.id.trim())}`,
    `site_name=${encodeURIComponent(siteNameOf(target.siteName))}`,
    `site_url=${encodeURIComponent(siteUrlOf(target.siteUrl))}`,
  ];
  return `${SHARE_ORIGIN}/?${params.join("&")}`;
}
