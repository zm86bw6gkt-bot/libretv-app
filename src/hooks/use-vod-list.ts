import { useCallback, useEffect, useRef, useState } from "react";

import { fetchVodList } from "@/api/client";
import type { VodItem } from "@/api/types";
import { siteKey } from "@/db/site-key";
import { isFirstOpenToday, readSync, resetSync, today, writeSync } from "@/db/sync";
import { countVods, queryVods } from "@/db/vod";
import type { VodSite } from "@/sites/types";
import { useSites } from "@/sites/use-sites";

/** 首屏一次展示多少条（三列网格，取 3 的倍数保证整行） */
const PAGE_SIZE = 18;
/** 每天首次打开补拉的前几页 */
const FIRST_PAGES = 5;
/** 下拉刷新只补拉最新一页 */
const REFRESH_PAGES = 1;
/** 下拉加载到底后再补拉的页数 */
const MORE_PAGES = 2;

/** 三种拉取意图：跨天首拉（重置游标）、下拉刷新（重取第 1 页）、续拉（接着游标往后） */
type PullMode = "first" | "refresh" | "more";

const PULL_PAGES: Record<PullMode, number> = {
  first: FIRST_PAGES,
  refresh: REFRESH_PAGES,
  more: MORE_PAGES,
};

/** 去重合并（接口与库都按 (站点, id) 唯一，直连同站即可） */
export function mergeVodItems(prev: VodItem[], next: VodItem[]): VodItem[] {
  const seen = new Set(prev.map((item) => `${item.siteDomain}#${item.id}`));
  return [...prev, ...next.filter((item) => !seen.has(`${item.siteDomain}#${item.id}`))];
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * 首页列表（xq.md #2）：**先读库 → 每天首次打开再拉前 5 页 → 合并显示**。
 * 无分类概念，只展示本站点按 vod_time 倒序的窗口；loadMore 优先读库，库见底再补拉。
 */
export function useVodList() {
  const { active, loading: sitesLoading, refresh: refreshSites } = useSites();

  const [items, setItems] = useState<VodItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  /** 正在后台补拉接口数据（列表已有内容时的角标） */
  const [syncing, setSyncing] = useState(false);
  /** 网络失败，正在展示本地内容 */
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const requestId = useRef(0);
  const moreBusy = useRef(false);
  const itemsRef = useRef<VodItem[]>([]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  /**
   * 从 sync 游标接着往后拉页；返回是否已到接口末页。
   * 各页并发请求（串行会按页数累加网络延迟），游标只推进到连续成功的前缀，
   * 失败的页留给下次 loadMore / 重试从断点继续。
   * reset 与「读游标」必须在同一段里执行，否则会被另一个任务的写入覆盖。
   *
   * 游标只增不减：refresh 需要重取第 1 页拿新片，但若把游标写回 1，已缓存的第 2..N 页
   * 会被 loadMore 当成没拉过再下一遍。
   */
  const pullPagesOnce = useCallback(
    async (site: VodSite, mode: PullMode): Promise<boolean> => {
      const d = siteKey(site);
      if (mode === "first") await resetSync(d);
      const saved = await readSync(d);
      const start = mode === "refresh" ? 0 : saved.pagesLoaded;
      const pages = Array.from({ length: PULL_PAGES[mode] }, (_, i) => start + 1 + i);
      const results = await Promise.allSettled(pages.map((pg) => fetchVodList(site, { pg })));

      const ok: Awaited<ReturnType<typeof fetchVodList>>[] = [];
      for (const r of results) {
        if (r.status !== "fulfilled") break;
        ok.push(r.value);
      }
      if (ok.length === 0) throw (results[0] as PromiseRejectedResult).reason;
      await writeSync(d, {
        date: today(),
        pagesLoaded: Math.max(saved.pagesLoaded, pages[ok.length - 1]),
      });

      const anyEmpty = ok.some((res) => res.list.length === 0);
      const last = ok[ok.length - 1];
      return anyEmpty || last.page >= last.pagecount;
    },
    [],
  );

  /**
   * 游标是「读 → 请求 → 写」：refresh 和 loadMore 并发时两次调用会读到同一个起点，
   * 重复拉同一批页，写入顺序还不确定（游标可能回退，下次又重拉一遍）。这里排队串行。
   */
  const pullQueue = useRef<Promise<unknown>>(Promise.resolve());
  const pullPages = useCallback(
    (site: VodSite, mode: PullMode): Promise<boolean> => {
      const run = () => pullPagesOnce(site, mode);
      const job = pullQueue.current.then(run, run);
      pullQueue.current = job.catch(() => undefined);
      return job;
    },
    [pullPagesOnce],
  );

  /** 首屏 / 下拉刷新 / 重试：读库 → 必要时拉接口 → 再读库合并 */
  const loadFresh = useCallback(
    async (id: number, site: VodSite, pull: boolean) => {
      const alive = () => id === requestId.current;
      const d = siteKey(site);
      // 下拉刷新保留当前窗口大小：否则已翻过的几十条会被缩回一屏，看起来像「刷新把内容清了」
      const limit = pull ? Math.max(PAGE_SIZE, itemsRef.current.length) : PAGE_SIZE;

      const local = await queryVods({ site: d, offset: 0, limit });
      if (!alive()) return;
      setItems(local);
      setError(null);
      setStale(false);
      if (local.length === 0) setLoading(true);

      if (site.demo) {
        // 演示站：数据预置在本地库，永不请求远程
        const total = await countVods(d).catch(() => local.length);
        if (!alive()) return;
        setHasMore(total > local.length);
        return;
      }

      let firstToday = false;
      try {
        firstToday = await isFirstOpenToday(d);
      } catch {
        firstToday = false;
      }
      if (!alive()) return;

      if (!pull && !firstToday && local.length > 0) {
        // 今天已经拉过：只读库，hasMore 交给本地游标
        const total = await countVods(d).catch(() => local.length);
        if (!alive()) return;
        setHasMore(total > local.length);
        return;
      }

      setSyncing(true);
      try {
        // 下拉刷新只重取第 1 页；每天首次打开仍补前 5 页（游标重置在 pullPages 内部串行完成）
        await pullPages(site, pull ? "refresh" : "first");
        if (!alive()) return;
        setStale(false);
      } catch (e) {
        if (!alive()) return;
        const total = await countVods(d).catch(() => local.length);
        if (!alive()) return;
        setStale(total > 0);
        setError(local.length === 0 ? messageOf(e) : null);
        setHasMore(total > local.length);
        return;
      } finally {
        if (alive()) setSyncing(false);
      }

      const merged = await queryVods({ site: d, offset: 0, limit });
      if (!alive()) return;
      const total = await countVods(d).catch(() => merged.length);
      if (!alive()) return;
      setItems(merged);
      setHasMore(total > merged.length);
    },
    [pullPages],
  );

  // 切换站点即重载首屏（setState 放进微任务，避免 effect 内同步 setState）
  useEffect(() => {
    if (!active) {
      requestId.current += 1;
      return;
    }
    const id = ++requestId.current;
    void Promise.resolve()
      .then(() => (id === requestId.current ? loadFresh(id, active, false) : undefined))
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [active, loadFresh]);

  const loadMore = useCallback(() => {
    const site = active;
    if (!site || loading || refreshing || moreBusy.current || !hasMore) return;
    const d = siteKey(site);
    const id = requestId.current;
    const alive = () => id === requestId.current;
    moreBusy.current = true;

    void Promise.resolve()
      .then(async () => {
        // 先读本地库，够一屏就直接追加（不置 syncing，避免角标闪烁）
        const offset = itemsRef.current.length;
        let next = await queryVods({ site: d, offset, limit: PAGE_SIZE });
        if (next.length >= PAGE_SIZE) {
          if (alive()) setItems((prev) => mergeVodItems(prev, next));
          return;
        }
        if (site.demo) {
          // 演示站没有远程可补，本地见底即结束
          if (next.length === 0) setHasMore(false);
          return;
        }
        // 库不足一屏（凑不出整行）→ 并发补拉几页接口，落库后重读
        setSyncing(true);
        const ended = await pullPages(site, "more");
        if (!alive()) return;
        next = await queryVods({ site: d, offset, limit: PAGE_SIZE });
        if (next.length === 0) {
          // 接口还没到底（只是这几页都是重复数据）时不判定结束，避免误锁死
          if (ended) setHasMore(false);
          return;
        }
        if (alive()) setItems((prev) => mergeVodItems(prev, next));
      })
      .catch((e: unknown) => {
        if (!alive()) return;
        setStale(true);
        if (itemsRef.current.length === 0) setError(messageOf(e));
      })
      .finally(() => {
        moreBusy.current = false;
        if (alive()) setSyncing(false);
      });
  }, [active, loading, refreshing, hasMore, pullPages]);

  const refresh = useCallback(() => {
    const site = active;
    if (!site) return;
    const id = ++requestId.current;
    setRefreshing(true);
    void Promise.resolve()
      .then(() => loadFresh(id, site, true))
      .finally(() => {
        if (id === requestId.current) setRefreshing(false);
      });
  }, [active, loadFresh]);

  const retry = useCallback(() => {
    const site = active;
    if (!site) return;
    const id = ++requestId.current;
    setLoading(true);
    void Promise.resolve()
      .then(() => loadFresh(id, site, true))
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [active, loadFresh]);

  return {
    active,
    sitesLoading,
    refreshSites,
    items,
    loading,
    refreshing,
    syncing,
    stale,
    error,
    hasMore,
    loadMore,
    refresh,
    retry,
  };
}
