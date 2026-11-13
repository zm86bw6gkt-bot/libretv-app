import { getDb, serializeWrite } from "./index";

/** 写入/更新站点行；site_name 传空时保留库里已有名字（避免把用户起的名字抹掉） */
export async function ensureSite(domain: string, name: string): Promise<void> {
  // 走写队列：多站点并行搜索时，裸的 runAsync 会插进别的 upsert 事务里（Expo 的
  // withTransactionAsync 不是独占的），对方一回滚这条站点行就跟着没了
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO site (site_domain, site_name, site_from) VALUES (?, ?, '')
       ON CONFLICT(site_domain) DO UPDATE SET
         site_name = CASE WHEN excluded.site_name <> '' THEN excluded.site_name ELSE site.site_name END`,
      domain,
      name,
    );
  });
}

/** 当前站点的来源标识；空串 = 不带 /from 段请求 */
export async function getSiteFrom(domain: string): Promise<string> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ site_from: string | null }>(
    "SELECT site_from FROM site WHERE site_domain = ?",
    domain,
  );
  return row?.site_from ?? "";
}

/**
 * 学到新的 m3u8 源标识（xq.md：详情里存在多个播放源时提取 m3u8 源并回写 site_from）。
 * 值没变就不写，且缺行时补建。
 */
export async function learnSiteFrom(domain: string, from: string): Promise<void> {
  if (!from) return;
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO site (site_domain, site_name, site_from) VALUES (?, '', ?)
       ON CONFLICT(site_domain) DO UPDATE SET site_from = excluded.site_from
       WHERE site.site_from <> excluded.site_from`,
      domain,
      from,
    );
  });
}
