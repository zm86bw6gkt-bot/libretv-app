import { Image, type ImageProps } from "expo-image";
import { useState } from "react";

import { httpFallbackSource, picSource, proxiedSource } from "@/api/pic";

interface Props extends Omit<ImageProps, "source"> {
  /** 图片 URL（也可能是 asset: 内置封面标识） */
  pic: string;
  /** 来源站域名（用于 Referer 防盗链） */
  refererDomain?: string;
  /** 全部取图方式都失败后回调（调用方决定是否收起占位/展示兜底） */
  onFinalError?: () => void;
}

/**
 * 取图阶段：直连 → https 降级 http（仅 https 源）→ 图片代理 → 放弃。
 * 覆盖三类线上失败：TLS 握手被断（图床拒绝非浏览器直连 / 域名无 HTTPS 服务）、
 * Referer/UA 防盗链、偶发网络抖动。
 */
type Stage = "direct" | "insecure" | "proxy";

function nextStage(stage: Stage, pic: string): Stage | null {
  if (stage === "direct") return /^https:\/\//i.test(pic) ? "insecure" : "proxy";
  if (stage === "insecure") return "proxy";
  return null;
}

const STAGE_LABEL: Record<Stage, string> = {
  direct: "直连",
  insecure: "http 降级",
  proxy: "图片代理",
};

export function VodImage({ pic, refererDomain, onFinalError, ...imageProps }: Props) {
  const key = `${pic}\n${refererDomain ?? ""}`;
  const [state, setState] = useState<{ key: string; stage: Stage }>({ key, stage: "direct" });
  // 渲染期检测到图变了就重置降级状态（React 官方推荐的 state 调整模式）
  if (state.key !== key) setState({ key, stage: "direct" });

  const source =
    state.stage === "proxy"
      ? proxiedSource(pic)
      : state.stage === "insecure"
        ? httpFallbackSource(pic, refererDomain)
        : picSource(pic, refererDomain);

  return (
    <Image
      {...imageProps}
      source={source}
      onError={() => {
        const next = nextStage(state.stage, pic);
        // 失败路径打日志，release 包可在 adb logcat 里按 VodImage 过滤定位域名
        if (next) {
          console.warn(`[VodImage] ${STAGE_LABEL[state.stage]}失败，改用${STAGE_LABEL[next]}: ${pic}`);
          setState({ key, stage: next });
        } else {
          console.warn(`[VodImage] 全部取图方式失败: ${pic}`);
          onFinalError?.();
        }
      }}
    />
  );
}
