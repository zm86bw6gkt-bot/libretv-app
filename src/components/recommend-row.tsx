import { useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { VideoCard } from "@/components/video-card";
import { Spacing } from "@/constants/theme";
import type { RecommendItem, RecommendReason } from "@/db/recommend";
import { useTranslation } from "@/i18n/provider";

/** 推荐理由 → 卡片副标题文案 */
function reasonLabel(t: ReturnType<typeof useTranslation>["t"], reason: RecommendReason): string {
  switch (reason.kind) {
    case "director":
      return t("recommend.sameDirector");
    case "series":
      return t("recommend.sameSeries");
    case "actor":
      return t("recommend.sameActor", { actor: reason.actor });
    case "type":
      return t("recommend.sameType");
    default:
      return t("recommend.popular");
  }
}

interface Props {
  items: RecommendItem[];
}

/**
 * 详情页底部「相关推荐」：与首页列表一致的三列海报网格，不横向滚动；
 * 推荐理由放在卡片副标题行（替代列表页的类型行）。
 */
export function RecommendRow({ items }: Props) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  /** 网格容器实测宽度：Web 滚动条、分屏时 window 宽度会偏大，实测更可靠 */
  const [gridWidth, setGridWidth] = useState(0);

  if (items.length === 0) return null;

  const available = gridWidth > 0 ? gridWidth : width - Spacing.three * 2;
  // 宽度向下取整：小数累加会让第三列被挤到下一行
  const itemWidth = Math.floor((available - Spacing.three * 2) / 3);

  return (
    <View style={styles.grid} onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
      {items.map(({ item, reason }) => (
        <View key={`${item.siteDomain}#${item.id}`} style={{ width: itemWidth }}>
          <VideoCard item={item} subtitle={reasonLabel(t, reason)} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: Spacing.three,
    rowGap: Spacing.four,
  },
});
