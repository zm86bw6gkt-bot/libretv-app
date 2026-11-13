import AsyncStorage from "@react-native-async-storage/async-storage";

/** 每个站点的同步进度（不建表，避免污染 xq.md 的五表结构） */
export interface SyncState {
  /** 上次首拉的日期（本地时区 YYYY-MM-DD） */
  date: string;
  /** 已拉到第几页，loadMore 从这里继续 */
  pagesLoaded: number;
}

const EMPTY: SyncState = { date: "", pagesLoaded: 0 };

const keyOf = (domain: string) => `libretv.sync.v1.${domain}`;

/** 今日键（本地时区，跨天即视为「今天首次打开」） */
export function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export async function readSync(domain: string): Promise<SyncState> {
  try {
    const raw = await AsyncStorage.getItem(keyOf(domain));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<SyncState>;
    return {
      date: typeof parsed.date === "string" ? parsed.date : "",
      pagesLoaded: typeof parsed.pagesLoaded === "number" ? parsed.pagesLoaded : 0,
    };
  } catch {
    return EMPTY;
  }
}

export async function writeSync(domain: string, state: SyncState): Promise<void> {
  try {
    await AsyncStorage.setItem(keyOf(domain), JSON.stringify(state));
  } catch {
    // 写标记失败只会导致下次再来一次首拉，不影响功能
  }
}

/** 该站点今天是否还没首拉过 */
export async function isFirstOpenToday(domain: string): Promise<boolean> {
  const state = await readSync(domain);
  return state.date !== today();
}

/** 下拉刷新：重置今日标记与已拉页数，从第 1 页重新开始 */
export async function resetSync(domain: string): Promise<void> {
  await writeSync(domain, EMPTY);
}
