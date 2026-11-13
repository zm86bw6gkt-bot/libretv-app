import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import type { VodItem } from '@/api/types';
import { HistoryRow } from '@/components/history-row';
import { LanguageSheet } from '@/components/language-sheet';
import { SiteManager } from '@/components/site-manager';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { VideoGrid } from '@/components/video-grid';
import { Accent, Gradients, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useVodList } from '@/hooks/use-vod-list';
import { useWatchHistory } from '@/hooks/use-watch-history';
import { useTranslation } from '@/i18n/provider';
import { useSites } from '@/sites/use-sites';

function IconButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const colors = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: colors.backgroundElement, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Ionicons name={icon} size={19} color={colors.text} />
    </Pressable>
  );
}

export default function HomeScreen() {
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const [managerOpen, setManagerOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const listRef = useRef<FlatList<VodItem>>(null);
  const [showBackTop, setShowBackTop] = useState(false);

  const onListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = e.nativeEvent.contentOffset.y > 400;
    setShowBackTop((prev) => (prev === next ? prev : next));
  }, []);

  const {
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
  } = useVodList();

  const { entries: history, refresh: refreshHistory } = useWatchHistory(10);

  const { sites, select: selectSite } = useSites();
  /** 本次进入首页是否已经自动让位过：让位之后用户手动切回演示站就不再干预 */
  const autoSwitched = useRef(false);

  // 当前停在演示站、而站点管理里正好两个站（演示站 + 用户自己的站）：首页自动切到另一个。
  // 只自动切一次，避免用户主动选回演示站时被反复弹走。
  useEffect(() => {
    if (autoSwitched.current || !active?.demo || sites.length !== 2) return;
    const other = sites.find((site) => !site.demo && site.id !== active.id);
    if (!other) return;
    autoSwitched.current = true;
    void selectSite(other.id).catch(() => undefined);
  }, [active, sites, selectSite]);

  // 看完片子返回首页时刷新「继续观看」
  const onFocus = useCallback(() => {
    void refreshHistory();
  }, [refreshHistory]);
  useFocusEffect(onFocus);

  const siteLabel = active ? active.name : sitesLoading ? t('home.sitesLoading') : t('home.noSite');

  const renderEmpty = () => {
    if (loading || (sitesLoading && !active)) {
      return <ActivityIndicator style={styles.empty} color={Accent.solid} />;
    }
    if (error) {
      return (
        <View style={styles.emptyBox}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
            {error}
          </ThemedText>
          <Pressable onPress={retry} hitSlop={8}>
            <ThemedText type="smallBold" style={styles.link}>
              {t('common.retry')}
            </ThemedText>
          </Pressable>
        </View>
      );
    }
    if (!active && !sitesLoading) {
      return (
        <View style={styles.emptyBox}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
            {t('home.noSiteHint')}
          </ThemedText>
          <Pressable onPress={() => setManagerOpen(true)} hitSlop={8}>
            <ThemedText type="smallBold" style={styles.link}>
              {t('home.addSite')}
            </ThemedText>
          </Pressable>
        </View>
      );
    }
    return (
      <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
        {t('common.empty')}
      </ThemedText>
    );
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.header}>
        <LinearGradient colors={Gradients.glow} style={styles.glow} pointerEvents="none" />

        <View style={styles.topBar}>
          <ThemedText style={styles.brand}>LibreTV</ThemedText>
          <View style={styles.actions}>
            <IconButton
              icon="language-outline"
              label={t('home.language')}
              onPress={() => setLanguageOpen(true)}
            />
            <IconButton
              icon="server-outline"
              label={t('home.siteManager')}
              onPress={() => setManagerOpen(true)}
            />
          </View>
        </View>
        <View style={styles.actionsRow}>
          <View
            style={[
              styles.sitePill,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border, flexShrink: 1 },
            ]}
          >
            <View style={styles.dot} />
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {siteLabel}
            </ThemedText>
          </View>
          <View style={styles.actions}>
            <IconButton icon="search" label={t('home.search')} onPress={() => router.push('/search')} />
            <IconButton
              icon="albums-outline"
              label={t('home.library')}
              onPress={() => router.push('/library')}
            />
          </View>
        </View>
      </SafeAreaView>

      <VideoGrid
        ref={listRef}
        data={items}
        onScroll={onListScroll}
        onEndReached={loadMore}
        refreshing={refreshing}
        onRefresh={refresh}
        ListHeaderComponent={history.length > 0 ? <HistoryRow entries={history} /> : undefined}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={
          items.length === 0 ? undefined : (
            <View style={styles.footer}>
              {loading || syncing ? <ActivityIndicator color={Accent.solid} /> : null}
              {syncing ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('home.syncing')}
                </ThemedText>
              ) : null}
              {stale ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('home.offlineNotice')}
                </ThemedText>
              ) : null}
              {/* 内容不足一屏时无法触发 onEndReached，提供手动加载入口 */}
              {hasMore && !loading && !syncing ? (
                <Pressable onPress={loadMore} hitSlop={8}>
                  <ThemedText type="smallBold" style={styles.link}>
                    {t('common.loadMore')}
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          )
        }
      />

      {/* 回到顶部：滚动一定距离后浮在右下角 */}
      {showBackTop ? (
        <Pressable
          onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
          hitSlop={8}
          accessibilityLabel={t('common.backToTop')}
          style={[
            styles.backTop,
            {
              backgroundColor: colors.backgroundElement,
              borderColor: colors.border,
              bottom: insets.bottom + Spacing.three,
            },
          ]}
        >
          <Ionicons name="arrow-up" size={20} color={colors.text} />
        </Pressable>
      ) : null}

      <SiteManager
        visible={managerOpen}
        onClose={() => setManagerOpen(false)}
        onChanged={() => void refreshSites()}
      />

      <LanguageSheet visible={languageOpen} onClose={() => setLanguageOpen(false)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    overflow: 'hidden',
  },
  glow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  brand: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '800',
    letterSpacing: 1,
  },
  sitePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'center',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Accent.solid,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    gap: Spacing.three,
    paddingTop: Spacing.two,
    alignItems: 'center',
  },
  backTop: {
    position: 'absolute',
    right: Spacing.three,
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 11,
  },
  empty: {
    marginTop: Spacing.six,
  },
  emptyBox: {
    marginTop: Spacing.five,
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  emptyText: {
    textAlign: 'center',
  },
  link: {
    color: Accent.solid,
  },
});
