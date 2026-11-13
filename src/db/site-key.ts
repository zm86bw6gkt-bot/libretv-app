import type { VodSite } from "@/sites/types";

/**
 * 数据库里的站点键 = 域名（subocj.com / cj.yayazy.net）。
 * 站点 id 是生成的（site-xxx），域名才稳定；取不到域名时回落 id。
 */
export function siteKey(site: VodSite): string {
  try {
    return new URL(site.baseUrl).host;
  } catch {
    return site.id;
  }
}
