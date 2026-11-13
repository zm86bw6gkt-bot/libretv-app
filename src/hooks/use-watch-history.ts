import { useCallback, useEffect, useState } from "react";

import { warnDb } from "@/db";
import { listLatestPerVod, removeHistory, type WatchEntry } from "@/db/watch-history";

/** 观看历史（跨站点：每个影片取最新一集，按时间倒序） */
export function useWatchHistory(limit = 100) {
  const [entries, setEntries] = useState<WatchEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // setState 全在 then 回调里（react-hooks/set-state-in-effect）
  const refresh = useCallback(
    () =>
      listLatestPerVod(limit).then(
        (list) => {
          setEntries(list);
          setLoading(false);
        },
        (e: unknown) => {
          warnDb("读取观看历史", e);
          setLoading(false);
        },
      ),
    [limit],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const remove = useCallback(
    async (site: string, vodId: string) => {
      try {
        await removeHistory(site, vodId);
      } catch (e) {
        warnDb("删除观看历史", e);
      }
      await refresh();
    },
    [refresh],
  );

  return { entries, loading, refresh, remove };
}
