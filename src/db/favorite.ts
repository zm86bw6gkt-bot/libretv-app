import type { VodItem } from "@/api/types";

import { getDb, serializeWrite } from "./index";

export interface FavoriteEntry {
  site: string;
  vodId: string;
  name: string;
  pic: string;
  typeName: string;
  updatedAt: string;
}

interface Row {
  site_domain: string;
  vod_id: string;
  vod_name: string | null;
  vod_pic: string | null;
  type_name: string | null;
  updated_at: string | null;
}

function toEntry(row: Row): FavoriteEntry {
  return {
    site: row.site_domain,
    vodId: row.vod_id,
    name: row.vod_name ?? "",
    pic: row.vod_pic ?? "",
    typeName: row.type_name ?? "",
    updatedAt: row.updated_at ?? "",
  };
}

export function favoriteToVod(entry: FavoriteEntry): VodItem {
  return {
    id: entry.vodId,
    siteDomain: entry.site,
    siteName: "",
    name: entry.name,
    pic: entry.pic,
    remarks: "",
    time: entry.updatedAt,
    timeAdd: "",
    typeName: entry.typeName,
    actor: "",
    director: "",
  };
}

export async function isFavorite(site: string, vodId: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM favorite WHERE site_domain = ? AND vod_id = ?",
    site,
    vodId,
  );
  return (row?.n ?? 0) > 0;
}

/** 切换收藏；返回切换后是否已收藏 */
export async function toggleFavorite(entry: {
  site: string;
  vodId: string;
  name: string;
  pic: string;
  typeName: string;
}): Promise<boolean> {
  return serializeWrite(async () => {
    const db = await getDb();
    if (await isFavorite(entry.site, entry.vodId)) {
      await db.runAsync(
        "DELETE FROM favorite WHERE site_domain = ? AND vod_id = ?",
        entry.site,
        entry.vodId,
      );
      return false;
    }
    await db.runAsync(
      `INSERT INTO favorite (site_domain, vod_id, vod_name, vod_pic, type_name, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(site_domain, vod_id) DO UPDATE SET
         vod_name = excluded.vod_name, vod_pic = excluded.vod_pic,
         type_name = excluded.type_name, updated_at = excluded.updated_at`,
      entry.site,
      entry.vodId,
      entry.name,
      entry.pic,
      entry.typeName,
      new Date().toISOString(),
    );
    return true;
  });
}

/** 全站收藏（跨站点，按收藏时间倒序） */
export async function listFavorites(): Promise<FavoriteEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>(
    "SELECT * FROM favorite ORDER BY updated_at DESC, rowid DESC",
  );
  return rows.map(toEntry);
}

export async function removeFavorite(site: string, vodId: string): Promise<void> {
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync("DELETE FROM favorite WHERE site_domain = ? AND vod_id = ?", site, vodId);
  });
}

/** 收藏详情的新鲜度：超过这个时间才重新回源（收藏列表只展示标题/海报） */
const DETAIL_FRESH_MS = 24 * 60 * 60 * 1000;

/**
 * 需要刷新详情的收藏 id（按站点分组）：缺 vod_detail 行，或详情超过 maxAgeMs 没更新过。
 * 不做全量刷新——收藏几百条时那等于每次冷启动都重下几百条、串行写几百次库，
 * 而绝大多数数据一个字都没变。
 */
export async function listStaleFavoriteGroups(
  maxAgeMs = DETAIL_FRESH_MS,
): Promise<{ site: string; ids: string[] }[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ site_domain: string; vod_id: string }>(
    `SELECT f.site_domain, f.vod_id
       FROM favorite f
       LEFT JOIN vod_detail d
         ON d.site_domain = f.site_domain AND d.vod_id = f.vod_id
      WHERE d.updated_at IS NULL OR d.updated_at < ?
      ORDER BY f.updated_at DESC`,
    new Date(Date.now() - maxAgeMs).toISOString(),
  );
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const list = groups.get(row.site_domain);
    if (list) list.push(row.vod_id);
    else groups.set(row.site_domain, [row.vod_id]);
  }
  return [...groups].map(([site, ids]) => ({ site, ids }));
}

/** 收藏批量刷新拿到新详情后，顺手更新收藏行的标题/海报 */
export async function refreshFavoriteMeta(
  site: string,
  vodId: string,
  meta: { name: string; pic: string; typeName: string },
): Promise<void> {
  if (!meta.name && !meta.pic) return;
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `UPDATE favorite SET vod_name = ?, vod_pic = ?, type_name = ?
       WHERE site_domain = ? AND vod_id = ?`,
      meta.name,
      meta.pic,
      meta.typeName,
      site,
      vodId,
    );
  });
}
