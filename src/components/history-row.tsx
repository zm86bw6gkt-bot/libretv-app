import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { VideoCard } from "@/components/video-card";
import { Gradients, Spacing } from "@/constants/theme";
import { watchEntryToVod, type WatchEntry } from "@/db/watch-history";
import { useTranslation } from "@/i18n/provider";

/** 首页顶部的「继续观看」横滑；没有记录时整块不渲染 */
export function HistoryRow({ entries }: { entries: WatchEntry[] }) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  /** 实测可用宽度（Web 滚动条、分屏时 window 宽度会偏大） */
  const [rowWidth, setRowWidth] = useState(0);

  if (entries.length === 0) return null;

  // 与三列网格同宽：可用宽度减去两个列间距后三等分
  const available = rowWidth > 0 ? rowWidth : width - Spacing.three * 2;
  const itemWidth = Math.floor((available - Spacing.three * 2) / 3);

  return (
    <View style={styles.wrap} onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
      <View style={styles.head}>
        <LinearGradient
          colors={Gradients.primary}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.bar}
        />
        <ThemedText style={styles.title}>{t("home.continueWatching")}</ThemedText>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {entries.map((entry) => (
          <View key={`${entry.site}#${entry.vodId}`} style={{ width: itemWidth }}>
            <VideoCard
              item={watchEntryToVod(entry)}
              progress={entry.duration > 0 ? entry.position / entry.duration : undefined}
            />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: Spacing.three,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginBottom: Spacing.two,
  },
  bar: {
    width: 3,
    height: 14,
    borderRadius: 2,
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "700",
  },
  row: {
    gap: Spacing.three,
  },
});
