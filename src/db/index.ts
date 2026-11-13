import * as SQLite from "expo-sqlite";

export const DB_NAME = "libretv.db";
/** 每次改 schema 都要 +1，并在 migrate() 里补一段升级语句 */
export const DATABASE_VERSION = 2;

/** 五张表：站点 / 影片列表 / 详情 / 播放源 / 观看记录；索引只为「按名、演员、导演搜索 + 按时间排序」服务 */
const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS site (
  site_domain TEXT PRIMARY KEY,
  site_name   TEXT,
  site_from   TEXT
);

CREATE TABLE IF NOT EXISTS vod (
  site_domain  TEXT NOT NULL,
  vod_id       TEXT NOT NULL,
  vod_name     TEXT,
  vod_pic      TEXT,
  vod_remarks  TEXT,
  vod_time     TEXT,
  vod_time_add TEXT,
  type_name    TEXT,
  vod_actor    TEXT,
  vod_director TEXT,
  updated_at   TEXT,
  PRIMARY KEY (site_domain, vod_id)
);
CREATE INDEX IF NOT EXISTS idx_vod_name     ON vod (site_domain, vod_name);
CREATE INDEX IF NOT EXISTS idx_vod_actor    ON vod (site_domain, vod_actor);
CREATE INDEX IF NOT EXISTS idx_vod_director ON vod (site_domain, vod_director);
CREATE INDEX IF NOT EXISTS idx_vod_time     ON vod (site_domain, vod_time DESC);

CREATE TABLE IF NOT EXISTS vod_detail (
  site_domain   TEXT NOT NULL,
  vod_id        TEXT NOT NULL,
  vod_area      TEXT,
  vod_lang      TEXT,
  vod_year      TEXT,
  vod_content   TEXT,
  vod_time      TEXT,
  vod_play_from TEXT,
  vod_play_url  TEXT,
  updated_at    TEXT,
  PRIMARY KEY (site_domain, vod_id)
);

CREATE TABLE IF NOT EXISTS watch_history (
  site_domain   TEXT NOT NULL,
  vod_id        TEXT NOT NULL,
  vod_name      TEXT,
  vod_pic       TEXT,
  episode_index INTEGER DEFAULT 0,
  episode_name  TEXT,
  position      INTEGER DEFAULT 0,
  duration      INTEGER DEFAULT 0,
  updated_at    TEXT,
  PRIMARY KEY (site_domain, vod_id, episode_index)
);

CREATE TABLE IF NOT EXISTS favorite (
  site_domain TEXT NOT NULL,
  vod_id      TEXT NOT NULL,
  vod_name    TEXT,
  vod_pic     TEXT,
  type_name   TEXT,
  updated_at  TEXT,
  PRIMARY KEY (site_domain, vod_id)
);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/** 老库补列（SQLite 的 ALTER TABLE 不支持 IF NOT EXISTS，先查 PRAGMA） */
async function ensureColumn(
  db: SQLite.SQLiteDatabase,
  table: string,
  column: string,
): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!columns.some((item) => item.name === column)) {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT;`);
  }
}

async function migrate(db: SQLite.SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  const version = row?.user_version ?? 0;
  if (version === DATABASE_VERSION) return;

  // 建表语句全部 IF NOT EXISTS，新库直接按最新结构建好
  await db.execAsync(SCHEMA_V1);
  // v1 → v2：vod / vod_detail 增加本地更新时间
  await ensureColumn(db, "vod", "updated_at");
  await ensureColumn(db, "vod_detail", "updated_at");
  await db.execAsync(`PRAGMA user_version = ${DATABASE_VERSION};`);
}

/** 懒加载单例；打开失败不缓存，下次调用重试 */
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync("PRAGMA journal_mode = WAL;");
      await migrate(db);
      return db;
    })().catch((e: unknown) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

/** 库不可用时只告警不抛出（降级为"这屏没有本地数据"） */
export function warnDb(context: string, error: unknown): void {
  console.warn(`[db] ${context} 失败`, error);
}

let writeQueue: Promise<unknown> = Promise.resolve();

/** 写操作串行化，避免多个 upsert 事务互相抢锁 */
export function serializeWrite<T>(job: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(job, job);
  writeQueue = result.catch(() => undefined);
  return result;
}
