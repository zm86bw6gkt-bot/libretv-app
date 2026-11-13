import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fetchVodDetailsBatch } from '@/api/client';
import type { VodItem } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { VideoCard } from '@/components/video-card';
import { VideoGrid } from '@/components/video-grid';
import { Gradients, Spacing } from '@/constants/theme';
import { warnDb } from '@/db';
import { favoriteToVod, listStaleFavoriteGroups, refreshFavoriteMeta } from '@/db/favorite';
import { siteKey } from '@/db/site-key';
import { watchEntryToVod } from '@/db/watch-history';
import { useFavorites } from '@/hooks/use-favorites';
import { useTheme } from '@/hooks/use-theme';
import { useWatchHistory } from '@/hooks/use-watch-history';
import { useTranslation } from '@/i18n/provider';
import { useSites } from '@/sites/use-sites';

type Tab = 'history' | 'favorite';

export default function LibraryScreen() {
  const colors = useTheme();
  const { t } = useTranslation();
  const { sites } = useSites();

  const [tab, setTab] = useState<Tab>('history');
  const { entries, refresh: refreshHistory, remove: removeHistory } = useWatchHistory();
  const { favorites, refresh: refreshFavorites, remove: removeFavorite } = useFavorites();

  const tabs: { id: Tab; label: string }[] = useMemo(
    () => [
      { id: 'history', label: t('library.history') },
      { id: 'favorite', label: t('library.favorite') },
    ],
    [t],
  );

  // 回到本页刷新：刚看完片子会多一条记录，刚取消收藏要同步
  const onFocus = useCallback(() => {
    void refreshHistory();
    void refreshFavorites();
  }, [refreshHistory, refreshFavorites]);
  useFocusEffect(onFocus);

  // 启动后一次性：只给「详情缺失 / 超过 24 小时没更新」的收藏补详情（vod_detail + 收藏行标题/海报）
  const refreshedRef = useRef(false);
  useEffect(() => {
    if (refreshedRef.current || sites.length === 0) return;
    refreshedRef.current = true;
    void (async () => {
      try {
        const groups = await listStaleFavoriteGroups();
        await Promise.all(
          groups.map(async ({ site, ids }) => {
            const target = sites.find((candidate) => siteKey(candidate) === site);
            if (!target) return;
            const details = await fetchVodDetailsBatch(target, ids);
            await Promise.all(
              details.map((detail) =>
                refreshFavoriteMeta(site, detail.id, {
                  name: detail.name,
                  pic: detail.pic,
                  typeName: detail.typeName,
                }),
              ),
            );
          }),
        );
        await refreshFavorites();
      } catch (e) {
        warnDb('刷新收藏详情', e);
      }
    })();
  }, [sites, refreshFavorites]);

  const entryMap = useMemo(
    () => new Map(entries.map((entry) => [`${entry.site}#${entry.vodId}`, entry])),
    [entries],
  );
  const data = useMemo(
    () => (tab === 'history' ? entries.map(watchEntryToVod) : favorites.map(favoriteToVod)),
    [tab, entries, favorites],
  );

  const confirmRemove = useCallback(
    (name: string, remove: () => void) => {
      Alert.alert(
        tab === 'history' ? t('library.removeHistory') : t('library.removeFavorite'),
        t('library.confirmRemove', { name }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('common.remove'), style: 'destructive', onPress: remove },
        ],
      );
    },
    [tab, t],
  );

  const renderItem = useCallback(
    ({ item }: { item: VodItem }) => {
      const key = `${item.siteDomain}#${item.id}`;
      if (tab === 'favorite') {
        return (
          <VideoCard
            item={item}
            onLongPress={() =>
              confirmRemove(item.name, () => void removeFavorite(item.siteDomain, item.id))
            }
          />
        );
      }
      const entry = entryMap.get(key);
      return (
        <VideoCard
          item={item}
          progress={entry && entry.duration > 0 ? entry.position / entry.duration : undefined}
          onLongPress={() => confirmRemove(item.name, () => void removeHistory(item.siteDomain, item.id))}
        />
      );
    },
    [tab, entryMap, confirmRemove, removeFavorite, removeHistory],
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.header}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityLabel={t('common.back')}
            style={[styles.backButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}
          >
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          </Pressable>

          <View style={styles.tabs}>
            {tabs.map(({ id, label }) => {
              const selected = id === tab;
              const chip = (
                <ThemedText
                  type={selected ? 'smallBold' : 'small'}
                  numberOfLines={1}
                  style={[styles.tabText, { color: selected ? '#ffffff' : colors.textSecondary }]}
                >
                  {label}
                </ThemedText>
              );
              return selected ? (
                <Pressable key={id} onPress={() => setTab(id)} style={styles.tab}>
                  <LinearGradient
                    colors={Gradients.primary}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.tabFill}
                  >
                    {chip}
                  </LinearGradient>
                </Pressable>
              ) : (
                <Pressable
                  key={id}
                  onPress={() => setTab(id)}
                  style={[styles.tab, styles.tabFill, { backgroundColor: colors.backgroundSelected }]}
                >
                  {chip}
                </Pressable>
              );
            })}
          </View>
        </View>
      </SafeAreaView>

      <VideoGrid
        data={data}
        renderItem={renderItem}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="time-outline" size={28} color={colors.backgroundSelected} />
            <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
              {tab === 'history' ? t('library.noHistory') : t('library.noFavorite')}
            </ThemedText>
          </View>
        }
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    marginBottom: Spacing.three,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    flexShrink: 1,
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginLeft: 'auto',
  },
  tab: {
    borderRadius: 999,
    overflow: 'hidden',
  },
  tabFill: {
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: Spacing.two - 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
  },
  emptyBox: {
    marginTop: Spacing.six,
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  emptyText: {
    textAlign: 'center',
  },
});
