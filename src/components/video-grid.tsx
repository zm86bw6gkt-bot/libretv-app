import { forwardRef, useCallback, useState } from "react";
import { FlatList, type FlatListProps, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { VodItem } from "@/api/types";
import { VideoCard } from "@/components/video-card";
import { Spacing } from "@/constants/theme";

type ItemRenderer = NonNullable<FlatListProps<VodItem>["renderItem"]>;

/** 模块级常量，避免每次渲染生成新的 renderItem */
const renderDefaultItem: ItemRenderer = ({ item }) => <VideoCard item={item} />;

type Props = Pick<
  FlatListProps<VodItem>,
  | "data"
  | "renderItem"
  | "ListHeaderComponent"
  | "ListFooterComponent"
  | "ListEmptyComponent"
  | "refreshing"
  | "onRefresh"
  | "onEndReached"
  | "onScroll"
>;

/**
 * 三列影视网格，支持下拉刷新与滚动到底自动翻页；renderItem 不传时用默认卡片。
 *
 * 宽度测量放在外层普通 View 上，而不是 FlatList 的 onLayout：
 * VirtualizedList 在空数据时会把 ListEmptyComponent 包装 View 的 onLayout
 * 转发给用户的 onLayout（上游行为），那个 View 在 contentContainer padding
 * 内侧，宽度比列表实际宽度小两个水平 padding，导致列宽被测小后一直滞留
 * （表现为「收藏为空 → 切到继续观看，卡片变小」）。
 */
export const VideoGrid = forwardRef<FlatList<VodItem>, Props>(function VideoGrid(props, ref) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  /** 实测列表宽度（Web 滚动条、分屏时 window 宽度会偏大） */
  const [listWidth, setListWidth] = useState(0);
  /** 首帧未测得宽度前隐藏列表，避免 fallback 宽度与实测不一致导致列宽跳动 */
  const measured = listWidth > 0;

  // 每列固定宽度：不足三个时保持与满行相同大小，不拉伸（「继续观看」同理）
  const itemWidth = Math.floor(((measured ? listWidth : width) - Spacing.three * 4) / 3);
  const itemRenderer = props.renderItem ?? renderDefaultItem;
  const renderItem: ItemRenderer = useCallback(
    (info) => <View style={{ width: itemWidth }}>{itemRenderer(info)}</View>,
    [itemWidth, itemRenderer],
  );

  return (
    <View style={styles.flex} onLayout={(e) => setListWidth(e.nativeEvent.layout.width)}>
      <FlatList
        {...props}
        ref={ref}
        style={[styles.list, measured ? undefined : styles.hidden]}
        keyExtractor={(item) => `${item.siteDomain}#${item.id}`}
        numColumns={3}
        renderItem={renderItem}
        columnWrapperStyle={styles.row}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Spacing.five + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
        onEndReachedThreshold={0.6}
        scrollEventThrottle={16}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  hidden: {
    opacity: 0,
  },
  row: {
    gap: Spacing.three,
    marginBottom: Spacing.four,
  },
  content: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.five,
  },
});
