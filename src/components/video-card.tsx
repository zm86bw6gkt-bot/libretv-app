import { LinearGradient } from "expo-linear-gradient";
import { Link } from "expo-router";
import { memo, useEffect, useState } from "react";
import { Pressable, StyleSheet, View, type DimensionValue } from "react-native";

import type { VodItem } from "@/api/types";
import { ImagePlaceholder } from "@/components/image-placeholder";
import { VodImage } from "@/components/vod-image";
import { ThemedText } from "@/components/themed-text";
import { Accent, Gradients, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

interface Props {
  item: VodItem;
  /** 覆盖 typeName 那一行（如「第 3 集」） */
  subtitle?: string;
  /** 多站点结果里标注来源站点（单站点列表不传） */
  siteLabel?: string;
  /** 0~1，海报底部进度条；不传则不显示 */
  progress?: number;
  /** 长按（「我的」页用来删除记录） */
  onLongPress?: () => void;
}

export const VideoCard = memo(function VideoCard({
  item,
  subtitle,
  siteLabel,
  progress,
  onLongPress,
}: Props) {
  const colors = useTheme();
  const sub = subtitle ?? item.typeName;
  const ratio = progress === undefined ? 0 : Math.max(0, Math.min(1, progress));
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [item.pic]);

  return (
    <Link
      href={{ pathname: "/detail/[id]", params: { id: item.id, site: item.siteDomain } }}
      asChild
    >
      <Pressable style={styles.card} onLongPress={onLongPress} delayLongPress={350}>
        <View style={[styles.poster, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
          {item.pic ? (
            <>
              {loaded || failed ? null : <ImagePlaceholder />}
              {failed ? null : (
                <VodImage
                  pic={item.pic}
                  refererDomain={item.siteDomain}
                  style={styles.image}
                  contentFit="cover"
                  transition={200}
                  priority="high"
                  onLoad={() => setLoaded(true)}
                  onFinalError={() => setFailed(true)}
                />
              )}
            </>
          ) : null}
          {siteLabel ? (
            <View style={styles.siteBadge}>
              <ThemedText style={styles.siteText} numberOfLines={1}>
                {siteLabel}
              </ThemedText>
            </View>
          ) : null}
          {item.remarks ? (
            <LinearGradient
              colors={Gradients.posterFade}
              style={styles.fade}
              pointerEvents="none"
            >
              <View style={styles.remarkBadge}>
                <ThemedText style={styles.remarkText} numberOfLines={1}>
                  {item.remarks}
                </ThemedText>
              </View>
            </LinearGradient>
          ) : null}
          {progress === undefined ? null : (
            <View style={styles.progressTrack} pointerEvents="none">
              <View style={[styles.progressFill, { width: `${ratio * 100}%` as DimensionValue }]} />
            </View>
          )}
        </View>
        <ThemedText numberOfLines={1} style={styles.name}>
          {item.name}
        </ThemedText>
        {sub ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.sub}>
            {sub}
          </ThemedText>
        ) : null}
      </Pressable>
    </Link>
  );
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
  },
  poster: {
    aspectRatio: 2 / 3,
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  image: {
    width: "100%",
    height: "100%",
  },
  siteBadge: {
    position: "absolute",
    top: Spacing.two,
    right: Spacing.two,
    maxWidth: "82%",
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  siteText: {
    color: "#E6EAF5",
    fontSize: 10,
    lineHeight: 14,
  },
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "42%",
    justifyContent: "flex-end",
    paddingHorizontal: Spacing.two,
    paddingBottom: Spacing.two,
  },
  remarkBadge: {
    alignSelf: "flex-start",
    backgroundColor: Accent.soft,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  remarkText: {
    color: "#C9D6FF",
    fontSize: 10,
    lineHeight: 14,
  },
  name: {
    marginTop: Spacing.two,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
  },
  sub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  progressTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  progressFill: {
    height: "100%",
    backgroundColor: Accent.solid,
  },
});
