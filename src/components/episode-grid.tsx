import { LinearGradient } from "expo-linear-gradient";
import { Pressable, StyleSheet, View } from "react-native";

import type { Episode } from "@/api/types";
import { ThemedText } from "@/components/themed-text";
import { Gradients, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

interface Props {
  episodes: Episode[];
  /** 当前播放集（详情页不传） */
  activeIndex?: number;
  onSelect: (episode: Episode, index: number) => void;
}

/** 流式换行的选集 chips，选中项用品牌渐变 */
export function EpisodeGrid({ episodes, activeIndex, onSelect }: Props) {
  const colors = useTheme();

  return (
    <View style={styles.wrap}>
      {episodes.map((episode, index) => {
        const active = activeIndex === index;
        const label = (
          <ThemedText
            type="small"
            style={[styles.label, { color: active ? "#ffffff" : colors.text }]}
            numberOfLines={1}
          >
            {episode.name}
          </ThemedText>
        );

        return active ? (
          <Pressable
            key={`${episode.name}-${index}`}
            onPress={() => onSelect(episode, index)}
            style={styles.chip}
          >
            <LinearGradient
              colors={Gradients.primary}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.chipFill}
            >
              {label}
            </LinearGradient>
          </Pressable>
        ) : (
          <Pressable
            key={`${episode.name}-${index}`}
            onPress={() => onSelect(episode, index)}
            style={[
              styles.chip,
              styles.chipFill,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}
          >
            {label}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two + 2,
  },
  chip: {
    borderRadius: 12,
    overflow: "hidden",
    minWidth: 78,
  },
  chipFill: {
    minHeight: 42,
    paddingHorizontal: Spacing.three,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  label: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "600",
  },
});
