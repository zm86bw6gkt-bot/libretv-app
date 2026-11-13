import { t } from "@/i18n";

import { normalizeBaseUrl } from "./normalize-url";

/** 容错解析用户输入的站点地址；非法输入抛已翻译的错误，正常路径见 normalize-url.ts */
export function normalizeSiteInput(raw: string): string {
  const result = normalizeBaseUrl(raw);
  if ("error" in result) {
    throw new Error(t(result.error === "empty" ? "error.emptyUrl" : "error.badUrl"));
  }
  return result.baseUrl;
}

/** 站点名留空时用域名兜底 */
export function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

/**
 * 两个接口基址是否指向同一端点（忽略大小写、尾斜杠、/at/xml 等请求后缀）。
 * 分享链接带回的基址与库里记录比对时用它，避免同站点因写法不同被重复入库。
 */
export function sameSiteBaseUrl(a: string, b: string): boolean {
  try {
    return normalizeSiteInput(a).toLowerCase() === normalizeSiteInput(b).toLowerCase();
  } catch {
    return false;
  }
}
