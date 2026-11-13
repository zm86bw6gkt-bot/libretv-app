/**
 * 站点接口地址的纯解析：不抛异常、不依赖 i18n，行为由 `bun test` 守住。
 *
 * 只回传接口基址（响应格式靠嗅探，不再作为配置）：
 * - "example.com" / "https://example.com"         → 补全 /api.php/provide/vod
 * - ".../api.php/provide/vod/at/xml"              → 去掉 /at/xml
 * - ".../api/provide/vod/"                        → 保留 /api/provide/vod（不带 api.php 的站）
 * - ".../api.php/provide/vod/from/dbm3u8"         → 去掉 /from/xxx（site_from 由库里的学习结果决定）
 */

/** MacCMS 接口的固定尾段；前面可能带 /api.php、/api 或自定义反代前缀 */
const VOD_SEGMENT = "/provide/vod";
/** 认不出路径时的默认基址（绝大多数采集站） */
const DEFAULT_VOD_PATH = "/api.php/provide/vod";
/** 响应格式后缀：属于请求选项，不是站点基址的一部分 */
const FORMAT_SUFFIXES = ["/at/xml", "/at/json"];

/** 解析成功给基址，失败给原因（empty = 空输入，bad = 不是合法 URL） */
export type NormalizeResult = { baseUrl: string } | { error: "empty" | "bad" };

export function normalizeBaseUrl(raw: string): NormalizeResult {
  let input = raw.trim();
  if (!input) return { error: "empty" };
  if (!/^https?:\/\//i.test(input)) input = "https://" + input;

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { error: "bad" };
  }

  let path = url.pathname.replace(/\/+$/, "");
  for (const suffix of FORMAT_SUFFIXES) {
    if (path.toLowerCase().endsWith(suffix)) {
      path = path.slice(0, -suffix.length);
      break;
    }
  }

  // 以最后一个 /provide/vod 定位基址：前缀（/api.php、/api、反代目录）原样保留，
  // 这样 https://example.com/api/provide/vod 这类自定义路径不会被补成 api.php 版本；
  // /from/xxx、/at/xml 这些后续段本来就落在切点之后，一并被丢掉。
  const vodIdx = path.toLowerCase().lastIndexOf(VOD_SEGMENT);
  const basePath = vodIdx >= 0 ? path.slice(0, vodIdx + VOD_SEGMENT.length) : DEFAULT_VOD_PATH;

  return { baseUrl: url.origin + basePath };
}
