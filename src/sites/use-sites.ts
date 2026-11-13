import { useCallback, useEffect, useRef, useState } from "react";

import {
  addSite,
  getActiveSite,
  loadSites,
  removeSite,
  setActiveSite,
  subscribeSites,
  updateSite,
} from "./store";
import type { VodSite } from "./types";

/**
 * 站点列表 + 当前站点。
 *
 * 数据本体在 sites/store 的模块缓存里，这里只负责镜像到组件 state 并订阅变更：
 * 任何一处增删改（站点管理、分享深链自动入库、切换当前站点）都会广播，
 * 所有挂载中的页面立刻同步，不用重启或手动下拉。
 */
export function useSites() {
  const [sites, setSites] = useState<VodSite[]>([]);
  const [active, setActive] = useState<VodSite | null>(null);
  const [loading, setLoading] = useState(true);
  /** 刷新序号：多次变更并发时只认最后一次，避免旧结果盖掉新结果 */
  const ticketRef = useRef(0);

  // setState 只放在 then 回调里，避免 effect 直接触发同步 setState（react-hooks/set-state-in-effect）
  const refresh = useCallback(() => {
    const ticket = ++ticketRef.current;
    return Promise.all([loadSites(), getActiveSite()]).then(([list, current]) => {
      if (ticket !== ticketRef.current) return;
      setSites(list);
      setActive(current);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 站点表被别处改动时自动跟上（例如详情页从分享链接入库的新站点）
  useEffect(() => subscribeSites(() => void refresh()), [refresh]);

  const select = useCallback(async (id: string) => {
    // 广播会触发各页面 refresh，这里不用再手动刷
    await setActiveSite(id);
  }, []);

  const add = useCallback(async (name: string, url: string) => addSite(name, url), []);

  const update = useCallback(
    async (id: string, patch: Partial<Omit<VodSite, "id">>) => updateSite(id, patch),
    [],
  );

  const remove = useCallback(async (id: string) => removeSite(id), []);

  return { sites, active, loading, refresh, select, add, update, remove };
}
