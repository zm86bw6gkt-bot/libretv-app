import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { searchAllSites } from '@/api/client';
import type { VodItem } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { VideoCard } from '@/components/video-card';
import { VideoGrid } from '@/components/video-grid';
import { Accent, Spacing } from '@/constants/theme';
import { warnDb } from '@/db';
import { searchLocalVods } from '@/db/vod';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/i18n/provider';
import { useSites } from '@/sites/use-sites';

/** 左右两侧固定等宽槽位，保证搜索框在页面上真正水平居中 */
const SIDE_SLOT = 40;
/** 本地库搜索的防抖：全表 LIKE，不值得每敲一个字查一次 */
const LOCAL_SEARCH_DEBOUNCE_MS = 200;

export default function SearchScreen() {
  const colors = useTheme();
  const { t } = useTranslation();
  const { sites, loading: sitesLoading } = useSites();
  /** 参与全局搜索的站点（站点管理里可逐个关闭；演示站只有本地数据，不参加远程搜索） */
  const searchSites = sites.filter((site) => site.searchable !== false && !site.demo);

  const [keyword, setKeyword] = useState('');
  /** 非空即代表已经点过「搜索」，展示多站点接口结果 */
  const [submitted, setSubmitted] = useState('');
  const [local, setLocal] = useState<VodItem[]>([]);
  const [remote, setRemote] = useState<VodItem[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const changeKeyword = (value: string) => {
    setKeyword(value);
    // 与已提交的关键词不再一致就退回「本地结果」模式
    if (value.trim() !== submitted) setSubmitted('');
    if (!value.trim()) setLocal([]);
  };

  // 未点搜索时展示库里的命中（片名/演员/导演三字段 LIKE，跨站点）。
  // LIKE 以 % 开头用不上索引，等于每次按键扫一遍 vod 表，所以先防抖 200ms。
  useEffect(() => {
    if (submitted) return;
    const wd = keyword.trim();
    if (!wd) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchLocalVods(wd)
        .then((list) => {
          if (!cancelled) setLocal(list);
        })
        .catch((e: unknown) => warnDb('本地搜索', e));
    }, LOCAL_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [keyword, submitted]);

  /** 点搜索：并行请求全部站点，命中会同时写入 vod 与 vod_detail */
  const runSearch = () => {
    const wd = keyword.trim();
    if (!wd || loading) return;
    setSubmitted(wd);
    setRemote([]);
    setErrors([]);
    setLoading(true);
    void searchAllSites(wd, searchSites)
      .then((outcome) => {
        setRemote(outcome.items);
        setErrors(outcome.errors);
      })
      .catch((e: unknown) => {
        setErrors([e instanceof Error ? e.message : String(e)]);
      })
      .finally(() => setLoading(false));
  };

  const items = submitted ? remote : local;
  const showSiteLabel = submitted.length > 0 && searchSites.length > 1;

  const renderEmpty = () => {
    if (!keyword.trim() && !submitted) {
      return (
        <View style={styles.emptyBox}>
          <Ionicons name="search" size={28} color={colors.backgroundSelected} />
          <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
            {t('search.hint')}
          </ThemedText>
        </View>
      );
    }
    if (loading) {
      return <ActivityIndicator style={styles.empty} color={Accent.solid} />;
    }
    if (sites.length === 0 && !sitesLoading) {
      return (
        <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
          {t('search.noSiteHint')}
        </ThemedText>
      );
    }
    if (searchSites.length === 0 && !sitesLoading) {
      return (
        <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
          {t('search.noSearchableSiteHint')}
        </ThemedText>
      );
    }
    return (
      <View style={styles.emptyBox}>
        <Ionicons name="sad-outline" size={28} color={colors.backgroundSelected} />
        <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
          {t('search.noResults', { kw: submitted || keyword.trim() })}
        </ThemedText>
      </View>
    );
  };

  const header =
    items.length === 0 ? undefined : (
      <View style={styles.resultHead}>
        <ThemedText type="small" themeColor="textSecondary">
          {submitted ? t('search.remoteResults') : t('search.localResults')} · {items.length}
        </ThemedText>
      </View>
    );

  const footer =
    errors.length === 0 ? undefined : (
      <View style={styles.footer}>
        {errors.map((message) => (
          <ThemedText key={message} type="small" themeColor="textSecondary" style={styles.errorText}>
            {message}
          </ThemedText>
        ))}
      </View>
    );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.header}>
        <View style={styles.topBar}>
          {/* 左槽位：返回 */}
          <View style={styles.slot}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityLabel={t('common.back')}
              style={[styles.slotButton, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.text} />
            </Pressable>
          </View>

          {/* 中间：搜索框（flex:1 且左右槽等宽 → 水平居中） */}
          <View
            style={[
              styles.searchField,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}
          >
            <Ionicons name="search" size={16} color={colors.textSecondary} />
            <TextInput
              value={keyword}
              onChangeText={changeKeyword}
              placeholder={t('search.placeholder')}
              placeholderTextColor={colors.textSecondary}
              returnKeyType="search"
              autoFocus
              selectionColor={Accent.solid}
              onSubmitEditing={runSearch}
              style={[styles.input, { color: colors.text }]}
            />
            {keyword ? (
              <Pressable
                onPress={() => changeKeyword('')}
                hitSlop={8}
                accessibilityLabel={t('common.cancel')}
              >
                <Ionicons name="close-circle" size={17} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          {/* 右槽位：发起多站点搜索 */}
          <View style={styles.slot}>
            {keyword.trim() ? (
              <Pressable
                onPress={runSearch}
                hitSlop={8}
                accessibilityLabel={t('home.search')}
                style={[styles.slotButton, { backgroundColor: Accent.soft, borderColor: colors.border }]}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={Accent.solid} />
                ) : (
                  <Ionicons name="arrow-forward" size={19} color={Accent.solid} />
                )}
              </Pressable>
            ) : (
              <View style={[styles.slotButton, styles.slotGhost]} />
            )}
          </View>
        </View>
      </SafeAreaView>

      <VideoGrid
        data={items}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={renderEmpty}
        renderItem={({ item }) => (
          <VideoCard
            item={item}
            siteLabel={showSiteLabel ? item.siteName || item.siteDomain : undefined}
          />
        )}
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
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  slot: {
    width: SIDE_SLOT,
    alignItems: 'center',
  },
  slotButton: {
    width: SIDE_SLOT,
    height: SIDE_SLOT,
    borderRadius: SIDE_SLOT / 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotGhost: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  searchField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    height: SIDE_SLOT,
    borderRadius: SIDE_SLOT / 2,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
  },
  /** 与站点管理表单一致：撑满容器高度 + 去内边距，文字才能垂直居中 */
  input: {
    flex: 1,
    alignSelf: 'stretch',
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 0,
    paddingHorizontal: 0,
    textAlignVertical: 'center',
  },
  resultHead: {
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  footer: {
    paddingTop: Spacing.three,
    gap: Spacing.one,
  },
  errorText: {
    lineHeight: 18,
  },
  empty: {
    marginTop: Spacing.six,
  },
  emptyBox: {
    marginTop: Spacing.six,
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  emptyText: {
    textAlign: 'center',
    paddingHorizontal: Spacing.four,
  },
});
