import type { VodItem } from "@/api/types";

import { getDb, serializeWrite } from "./index";

interface VodRow {
  site_domain: string;
  vod_id: string;
  vod_name: string | null;
  vod_pic: string | null;
  vod_remarks: string | null;
  vod_time: string | null;
  vod_time_add: string | null;
  type_name: string | null;
  vod_actor: string | null;
  vod_director: string | null;
}

const COLUMNS =
  "site_domain, vod_id, vod_name, vod_pic, vod_remarks, vod_time, vod_time_add, type_name, vod_actor, vod_director, updated_at";
const PLACEHOLDERS = "?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?";
const UPSERT_SQL = `INSERT INTO vod (${COLUMNS}) VALUES (${PLACEHOLDERS})
ON CONFLICT(site_domain, vod_id) DO UPDATE SET
  vod_name = excluded.vod_name,
  vod_pic = excluded.vod_pic,
  vod_remarks = excluded.vod_remarks,
  vod_time = excluded.vod_time,
  vod_time_add = excluded.vod_time_add,
  type_name = excluded.type_name,
  vod_actor = excluded.vod_actor,
  vod_director = excluded.vod_director,
  updated_at = excluded.updated_at`;

function toItem(row: VodRow): VodItem {
  return {
    id: row.vod_id,
    siteDomain: row.site_domain,
    siteName: "",
    name: row.vod_name ?? "",
    pic: row.vod_pic ?? "",
    remarks: row.vod_remarks ?? "",
    time: row.vod_time ?? "",
    timeAdd: row.vod_time_add ?? "",
    typeName: row.type_name ?? "",
    actor: row.vod_actor ?? "",
    director: row.vod_director ?? "",
  };
}

function rowOf(domain: string, item: VodItem) {
  return [
    domain,
    item.id,
    item.name,
    item.pic,
    item.remarks,
    item.time,
    item.timeAdd,
    item.typeName,
    item.actor,
    item.director,
    new Date().toISOString(),
  ];
}

/** 批量入库；同 (site_domain, vod_id) 覆盖写（列表接口与详情接口都会喂进来） */
export async function upsertVods(domain: string, items: VodItem[]): Promise<void> {
  if (items.length === 0) return;
  await serializeWrite(async () => {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      const stmt = await db.prepareAsync(UPSERT_SQL);
      try {
        for (const item of items) {
          await stmt.executeAsync(...rowOf(domain, item));
        }
      } finally {
        await stmt.finalizeAsync();
      }
    });
  });
}

/** 某个站点的本地列表页（按 vod_time 倒序） */
export async function queryVods(opts: {
  site: string;
  offset: number;
  limit: number;
}): Promise<VodItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<VodRow>(
    `SELECT * FROM vod WHERE site_domain = ?
     ORDER BY vod_time DESC, rowid DESC LIMIT ? OFFSET ?`,
    opts.site,
    opts.limit,
    opts.offset,
  );
  return rows.map(toItem);
}

export async function countVods(site: string): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM vod WHERE site_domain = ?",
    site,
  );
  return row?.n ?? 0;
}

/** 搜索页未提交时的本地命中：片名 / 演员 / 导演 三字段 LIKE，跨站点 */
export async function searchLocalVods(keyword: string, limit = 60): Promise<VodItem[]> {
  const wd = keyword.trim();
  if (!wd) return [];
  // 转义 LIKE 的通配符而不是删掉它们：删掉会把「100%」悄悄搜成「100」「a_b」搜成「ab」
  const like = `%${wd.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const db = await getDb();
  const rows = await db.getAllAsync<VodRow>(
    `SELECT * FROM vod
     WHERE vod_name LIKE ? ESCAPE '\\'
        OR vod_actor LIKE ? ESCAPE '\\'
        OR vod_director LIKE ? ESCAPE '\\'
     ORDER BY vod_time DESC, rowid DESC LIMIT ?`,
    like,
    like,
    like,
    limit,
  );
  return rows.map(toItem);
}

export async function getVodItem(site: string, vodId: string): Promise<VodItem | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<VodRow>(
    "SELECT * FROM vod WHERE site_domain = ? AND vod_id = ?",
    site,
    vodId,
  );
  return row ? toItem(row) : null;
}

/**
 * vod 表不超过 3000 条，超出时删掉 vod_time 最早的（异步、失败静默）。
 * 只清 vod；vod_detail / watch_history / favorite 中仍引用的 (site_domain, vod_id) 一律保留。
 */
export async function pruneVods(keep = 3000): Promise<void> {
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `DELETE FROM vod
       WHERE rowid IN (
         SELECT rowid FROM vod ORDER BY vod_time DESC, rowid DESC LIMIT -1 OFFSET ?
       )
       AND NOT EXISTS (
         SELECT 1 FROM vod_detail d
         WHERE d.site_domain = vod.site_domain AND d.vod_id = vod.vod_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM watch_history w
         WHERE w.site_domain = vod.site_domain AND w.vod_id = vod.vod_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM favorite f
         WHERE f.site_domain = vod.site_domain AND f.vod_id = vod.vod_id
       )`,
      keep,
    );
  });
}
