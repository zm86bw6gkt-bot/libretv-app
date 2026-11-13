import { useCallback, useEffect, useState } from "react";

import { warnDb } from "@/db";
import { listFavorites, removeFavorite, type FavoriteEntry } from "@/db/favorite";

/** 收藏列表（跨站点，按收藏时间倒序） */
export function useFavorites() {
  const [favorites, setFavorites] = useState<FavoriteEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(
    () =>
      listFavorites().then(
        (list) => {
          setFavorites(list);
          setLoading(false);
        },
        (e: unknown) => {
          warnDb("读取收藏", e);
          setLoading(false);
        },
      ),
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const remove = useCallback(
    async (site: string, vodId: string) => {
      try {
        await removeFavorite(site, vodId);
      } catch (e) {
        warnDb("删除收藏", e);
      }
      await refresh();
    },
    [refresh],
  );

  return { favorites, loading, refresh, remove };
}
