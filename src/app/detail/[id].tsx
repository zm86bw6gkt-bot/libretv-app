import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { stripHtml } from '@/api/clean';
import { fetchVodDetail } from '@/api/client';
import type { PlaySource, VodDetail } from '@/api/types';
import { PlayerOverlay } from '@/components/player-overlay';
import { VodImage } from '@/components/vod-image';
import { RecommendRow } from '@/components/recommend-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Accent, Gradients, Spacing } from '@/constants/theme';
import { warnDb } from '@/db';
import { DEMO_DOMAIN, ensureDemoData } from '@/db/demo';
import { isFavorite, toggleFavorite } from '@/db/favorite';
import { recommendVods, type RecommendItem } from '@/db/recommend';
import { siteKey } from '@/db/site-key';
import { getVodDetailLocal, type LocalVodDetail } from '@/db/vod-detail';
import { getLatestEntry, isResumable, type WatchEntry } from '@/db/watch-history';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/i18n/provider';
import { resolveShareUrl } from '@/share/short-link';
import { hostOf, normalizeSiteInput, sameSiteBaseUrl } from '@/sites/normalize';
import {
  DEMO_SITE,
  ensureSiteFromDeepLink,
  ensureSiteFromDeepLinkUrl,
  isDefaultSiteName,
} from '@/sites/store';
import type { VodSite } from '@/sites/types';
import { useSites } from '@/sites/use-sites';

/** 本地详情在一小时内更新过就直接使用，不再请求接口 */
const DETAIL_FRESH_MS = 60 * 60 * 1000;

/** 播放源只留 m3u8 后可能有多个线路，选集数最多的那条 */
function pickSource(sources: PlaySource[]): PlaySource | null {
  return sources.reduce<PlaySource | null>(
    (best, source) => (!best || source.episodes.length > best.episodes.length ? source : best),
    null,
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <View style={styles.sectionTitleRow}>
      <LinearGradient colors={Gradients.primary} style={styles.titleBar} />
      <ThemedText style={styles.sectionTitle}>{children}</ThemedText>
    </View>
  );
}

export default function DetailScreen() {
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const { t, locale } = useTranslation();
  const { id, site: siteParam, site_url: siteUrlParam, site_name: siteNameParam } =
    useLocalSearchParams<{ id: string; site?: string; site_url?: string; site_name?: string }>();
  const { sites, active, loading: sitesLoading } = useSites();

  /** 分享链接带回的接口基址（归一化后）；非法值视为未携带 */
  const sharedBaseUrl = useMemo(() => {
    const raw = siteUrlParam?.trim();
    if (!raw) return null;
    try {
      return normalizeSiteInput(raw);
    } catch {
      return null;
    }
  }, [siteUrlParam]);

  /** 分享链接带回的站点名（仅用于新站入库时命名） */
  const sharedSiteName = siteNameParam?.trim() ?? '';

  /** 不带站点参数时用当前站点；带 site_url 时先按基址、再按域名找回 */
  const site: VodSite | null = useMemo(() => {
    if (sharedBaseUrl) {
      const host = hostOf(sharedBaseUrl);
      const byUrl = sites.find((candidate) => sameSiteBaseUrl(candidate.baseUrl, sharedBaseUrl));
      if (byUrl) return byUrl;
      // 演示站被用户删掉后，分享链接仍按演示站（纯本地数据）打开
      if (host === DEMO_DOMAIN) return DEMO_SITE;
      // 同域名记录的接口路径不对：先按分享链接里的基址渲染，后台再纠正入库
      const byHost = sites.find((candidate) => siteKey(candidate) === host);
      if (byHost) return { ...byHost, baseUrl: sharedBaseUrl };
      return { id: host || sharedBaseUrl, name: sharedSiteName || host, baseUrl: sharedBaseUrl };
    }

    const domain = siteParam?.trim();
    if (!domain) return active;
    const found = sites.find((candidate) => siteKey(candidate) === domain);
    if (found) return found;
    // 旧链接只带域名：演示站仍走内置记录，其余按默认接口路径打开
    if (domain === DEMO_DOMAIN) return DEMO_SITE;
    return {
      id: domain,
      name: domain,
      baseUrl: `https://${domain}/api.php/provide/vod`,
    };
  }, [sharedBaseUrl, sharedSiteName, siteParam, sites, active]);

  /** 已处理过的深链标识：避免 effect 重复入库 */
  const importedSitesRef = useRef<Set<string>>(new Set());

  // 分享链接带入的站点：本地没有就按接口基址入库；已有记录只补「域名兜底」的名字。
  // 入库后由 sites/store 广播，所有页面的 useSites 自动刷新，这里不用手动 refresh。
  useEffect(() => {
    if (sitesLoading) return;

    // 新契约：按完整基址匹配 / 入库（顺带补齐站点名、纠正同域名记录里的旧路径）
    if (sharedBaseUrl) {
      const existing = sites.find((candidate) => sameSiteBaseUrl(candidate.baseUrl, sharedBaseUrl));
      /** 库里有名字（用户起的或上次分享补的）就不再覆盖，只缺名字时才用链接里的 site_name */
      const needsName = Boolean(sharedSiteName) && (!existing || isDefaultSiteName(existing));
      if (existing && !needsName) return;
      if (importedSitesRef.current.has(sharedBaseUrl)) return;
      importedSitesRef.current.add(sharedBaseUrl);
      void ensureSiteFromDeepLinkUrl(sharedSiteName, sharedBaseUrl).catch((e: unknown) =>
        warnDb('保存分享站点', e),
      );
      return;
    }

    // 旧契约：只带域名
    const domain = siteParam?.trim();
    if (!domain) return;
    if (sites.some((candidate) => siteKey(candidate) === domain)) return;
    if (importedSitesRef.current.has(domain)) return;
    importedSitesRef.current.add(domain);
    void ensureSiteFromDeepLink(domain).catch((e: unknown) => warnDb('保存分享站点', e));
  }, [siteParam, sharedBaseUrl, sharedSiteName, sites, sitesLoading]);

  /** 只在 Promise 回调里更新，key 与当前 id 不匹配时视为仍在加载 */
  const [result, setResult] = useState<{
    key: string;
    detail: VodDetail | null;
    error: string | null;
    /** 网络失败、展示的是本地缓存的详情 */
    offline: boolean;
  } | null>(null);
  const [favorited, setFavorited] = useState(false);
  const [history, setHistory] = useState<WatchEntry | null>(null);
  const [recommend, setRecommend] = useState<RecommendItem[]>([]);
  const [playing, setPlaying] = useState(false);
  /** 分享中：首次要等短链服务生成，期间按钮转圈并防重复点击 */
  const [sharing, setSharing] = useState(false);

  const domain = site ? siteKey(site) : "";
  const key = `${domain}#${id}`;

  // 先库后网（xq.md #3）：本地详情一小时内更新过就直接用，否则再请求接口覆盖
  useEffect(() => {
    if (!site || !id) return;
    let cancelled = false;
    const target = site;
    const currentKey = `${siteKey(site)}#${id}`;

    const load = async () => {
      // 冷启动直达演示站内容：先把预置数据写完，避免短暂 notFound
      if (target.demo) await ensureDemoData();

      let cached: LocalVodDetail | null = null;
      try {
        cached = await getVodDetailLocal(siteKey(target), id);
      } catch (e) {
        warnDb('读取本地详情', e);
      }
      if (cancelled) return;

      if (cached) {
        setResult({ key: currentKey, detail: cached.detail, error: null, offline: false });
        // 本地详情够新：不再拉远程，避免每次进详情都发请求
        if (cached.updatedAt !== null && Date.now() - cached.updatedAt < DETAIL_FRESH_MS) return;
      }
      if (target.demo) {
        // 演示站：详情预置在本地库，永不请求远程；无缓存行时交给渲染层的 notFound 兜底
        if (!cached) setResult({ key: currentKey, detail: null, error: null, offline: false });
        return;
      }

      try {
        const data = await fetchVodDetail(target, id);
        if (!cancelled) setResult({ key: currentKey, detail: data, error: null, offline: false });
      } catch (e) {
        if (cancelled) return;
        const message = e instanceof Error ? e.message : String(e);
        setResult((prev) =>
          prev && prev.key === currentKey && prev.detail
            ? { ...prev, error: message, offline: true }
            : { key: currentKey, detail: null, error: message, offline: false },
        );
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [site, id]);

  // 收藏状态与最近观看进度
  useEffect(() => {
    if (!domain || !id) return;
    let cancelled = false;
    Promise.all([isFavorite(domain, id), getLatestEntry(domain, id)])
      .then(([fav, entry]) => {
        if (cancelled) return;
        setFavorited(fav);
        setHistory(entry);
      })
      .catch((e: unknown) => warnDb('读取收藏/历史', e));
    return () => {
      cancelled = true;
    };
  }, [domain, id]);

  const matched = result && result.key === key ? result : null;
  const detail = matched?.detail ?? null;

  // 相关推荐（xq.md #6）：从 vod 表按 导演 / 主演 / 片名 / 类型 打分
  useEffect(() => {
    if (!detail) return;
    let cancelled = false;
    recommendVods(detail)
      .then((list) => {
        if (!cancelled) setRecommend(list);
      })
      .catch((e: unknown) => warnDb('生成相关推荐', e));
    return () => {
      cancelled = true;
    };
  }, [detail]);

  const playSource = pickSource(detail?.playSources ?? []);
  const resume = isResumable(history);
  const loading = (!!site && !matched) || (!site && sitesLoading);
  const error = matched?.error ?? (!site && !sitesLoading ? t('detail.noSite') : null);

  const toggleFav = () => {
    if (!detail || !site) return;
    void toggleFavorite({
      site: domain,
      vodId: id,
      name: detail.name,
      pic: detail.pic,
      typeName: detail.typeName,
    })
      .then(setFavorited)
      .catch((e: unknown) => warnDb('切换收藏', e));
  };

  /**
   * 分享的是落地页网页：只带 id 与站点信息，片名/封面由落地页自行请求接口。
   * 链接先换短链（命中缓存瞬间出），短链不可用时静默回退长链——分享永远可用。
   */
  const shareDetail = async () => {
    if (!detail || !site || sharing) return;
    setSharing(true);
    try {
      const url = await resolveShareUrl({ id, siteName: site.name, siteUrl: site.baseUrl });
      // Android 只读 message（url 字段仅 iOS 生效），链接必须拼进正文
      const message = `${t('detail.shareText', { name: detail.name })}\n${url}`;
      await Share.share({ message, title: detail.name }, { dialogTitle: t('detail.share') });
    } catch {
      // 用户取消分享或系统面板异常：不打断当前操作
    } finally {
      setSharing(false);
    }
  };

  /** 标签列宽：中文两字 44 够用；英文标签更长（Language / Also known as），给宽列避免换行 */
  const metaLabelWidth = locale === 'en' ? 96 : 44;

  const metaRows: { label: string; value: string }[] = detail
    ? [
        { label: t('detail.director'), value: detail.director },
        { label: t('detail.actor'), value: detail.actor },
        { label: t('detail.area'), value: detail.area },
        { label: t('detail.lang'), value: detail.lang },
        { label: t('detail.year'), value: detail.year },
        { label: t('detail.alias'), value: detail.sub },
      ].filter((row) => row.value)
    : [];

  const topMeta = [detail?.typeName, detail?.year].filter(Boolean).join(' · ');
  const synopsis = useMemo(() => stripHtml(detail?.content ?? ''), [detail]);

  const playLabel = resume
    ? t('detail.resume', {
        episode: resume.episodeName || t('episode.n', { n: resume.episodeIndex + 1 }),
      })
    : t('detail.play');

  return (
    <ThemedView style={styles.container}>
      {/* 悬浮返回 + 收藏：叠在头图之上 */}
      <View style={styles.backLayer} pointerEvents="box-none">
        <SafeAreaView edges={['top']} style={styles.backRow}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityLabel={t('common.back')}
            style={[styles.backButton, { borderColor: 'rgba(255,255,255,0.14)' }]}
          >
            <Ionicons name="chevron-back" size={22} color="#ffffff" />
          </Pressable>

          {detail ? (
            <View style={styles.topActions}>
              <Pressable
                onPress={shareDetail}
                disabled={sharing}
                hitSlop={8}
                accessibilityLabel={t('detail.share')}
                accessibilityState={{ busy: sharing, disabled: sharing }}
                style={[styles.backButton, { borderColor: 'rgba(255,255,255,0.14)' }]}
              >
                {sharing ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Ionicons name="share-social-outline" size={19} color="#ffffff" />
                )}
              </Pressable>

              <Pressable
                onPress={toggleFav}
                hitSlop={8}
                accessibilityLabel={t('detail.favorite')}
                style={[styles.backButton, { borderColor: 'rgba(255,255,255,0.14)' }]}
              >
                {favorited ? (
                  <LinearGradient
                    colors={Gradients.primary}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.favFill}
                  >
                    <Ionicons name="bookmark" size={20} color="#ffffff" />
                  </LinearGradient>
                ) : (
                  <Ionicons name="bookmark-outline" size={20} color="#ffffff" />
                )}
              </Pressable>
            </View>
          ) : null}
        </SafeAreaView>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.stateBox} color={Accent.solid} />
      ) : error || !detail ? (
        <View style={styles.stateBox}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
            {error ?? t('detail.notFound')}
          </ThemedText>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <ThemedText type="smallBold" style={styles.link}>
              {t('common.back')}
            </ThemedText>
          </Pressable>
        </View>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={[
              styles.scroll,
              { paddingBottom: Spacing.three + insets.bottom },
            ]}
            showsVerticalScrollIndicator={false}
          >
          {/* 头图：模糊海报做背景 + 渐变压暗过渡到页面底色 */}
          <View style={styles.hero}>
            {detail.pic ? (
              <VodImage
                pic={detail.pic}
                refererDomain={site ? siteKey(site) : undefined}
                style={styles.heroImage}
                contentFit="cover"
                blurRadius={32}
                transition={220}
              />
            ) : null}
            <LinearGradient colors={Gradients.heroFade} style={styles.heroFade} />
            <View style={[styles.heroInner, { paddingTop: insets.top + 56 }]}>
              <View style={styles.heroRow}>
                <View style={styles.poster}>
                  {detail.pic ? (
                    <VodImage pic={detail.pic} refererDomain={site ? siteKey(site) : undefined} style={styles.posterImage} contentFit="cover" />
                  ) : (
                    <View style={[styles.posterImage, { backgroundColor: colors.backgroundElement }]} />
                  )}
                </View>

                <View style={styles.heroInfo}>
                  <View style={styles.heroText}>
                    <ThemedText style={styles.title} numberOfLines={2}>
                      {detail.name}
                    </ThemedText>

                    {detail.remarks || topMeta || site ? (
                      <View style={styles.tagRow}>
                        {detail.remarks ? (
                          <LinearGradient
                            colors={Gradients.primary}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={styles.remarkPill}
                          >
                            <ThemedText style={styles.remarkPillText} numberOfLines={1}>
                              {detail.remarks}
                            </ThemedText>
                          </LinearGradient>
                        ) : null}

                        <View style={styles.topMetaRow}>
                          {site ? (
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              numberOfLines={1}
                              style={styles.siteName}
                            >
                              {site.name}
                            </ThemedText>
                          ) : null}

                          {topMeta ? (
                            <ThemedText
                              type="small"
                              themeColor="textSecondary"
                              numberOfLines={1}
                              style={styles.topMeta}
                            >
                              {topMeta}
                            </ThemedText>
                          ) : null}
                        </View>
                      </View>
                    ) : null}
                  </View>

                  {playSource ? (
                    <Pressable onPress={() => setPlaying(true)} style={styles.playWrap}>
                      <LinearGradient
                        colors={Gradients.primary}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.playButton}
                      >
                        <Ionicons name="play" size={16} color="#ffffff" />
                        <ThemedText style={styles.playText} numberOfLines={1}>
                          {playLabel}
                        </ThemedText>
                      </LinearGradient>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          </View>

          <View style={styles.body}>
            {matched?.offline ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('detail.offlineNotice')}
              </ThemedText>
            ) : null}

            {playSource ? null : (
              <ThemedText type="small" themeColor="textSecondary">
                {t('player.noEpisodes')}
              </ThemedText>
            )}

            {synopsis ? (
              <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <SectionTitle>{t('detail.synopsis')}</SectionTitle>
                <ThemedText type="small" themeColor="textSecondary" style={styles.synopsis}>
                  {synopsis}
                </ThemedText>
              </View>
            ) : null}

            {metaRows.length > 0 ? (
              <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <SectionTitle>{t('detail.meta')}</SectionTitle>
                {metaRows.map((row) => (
                  <View key={row.label} style={styles.metaRow}>
                    <ThemedText
                      type="small"
                      themeColor="textSecondary"
                      style={[styles.metaLabel, { minWidth: metaLabelWidth }]}
                    >
                      {row.label}
                    </ThemedText>
                    <ThemedText type="small" style={styles.metaValue} numberOfLines={3}>
                      {row.value}
                    </ThemedText>
                  </View>
                ))}
              </View>
            ) : null}

            {recommend.length > 0 ? (
              <View style={styles.recommendSection}>
                <SectionTitle>{t('recommend.title')}</SectionTitle>
                <RecommendRow items={recommend} />
              </View>
            ) : null}
          </View>
          </ScrollView>
        </>
      )}

      {/* initialIndex 用记录里的集数（只有 seek 看 isResumable）：否则看完一集再进来会从第 1 集重开 */}
      {playing && detail && playSource ? (
        <PlayerOverlay
          title={detail.name}
          episodes={playSource.episodes}
          initialIndex={history?.episodeIndex ?? 0}
          siteDomain={domain}
          vodId={id}
          pic={detail.pic}
          onClose={() => {
            setPlaying(false);
            // 关闭后刷新进度，让「继续观看」按钮立刻跳到新位置
            void getLatestEntry(domain, id)
              .then(setHistory)
              .catch((e: unknown) => warnDb('刷新播放进度', e));
          }}
        />
      ) : null}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    paddingHorizontal: Spacing.three,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  backButton: {
    marginTop: Spacing.two,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  favFill: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateBox: {
    marginTop: Spacing.six,
    alignItems: 'center',
    gap: Spacing.two,
  },
  centerText: {
    textAlign: 'center',
    paddingHorizontal: Spacing.four,
  },
  link: {
    color: Accent.solid,
  },
  scroll: {
    paddingBottom: Spacing.six,
  },
  hero: {
    paddingBottom: Spacing.three,
  },
  heroImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  heroFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroInner: {
    width: '100%',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.three,
  },
  poster: {
    width: 104,
    aspectRatio: 2 / 3,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: '#101218',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  heroInfo: {
    flex: 1,
    gap: Spacing.two,
    justifyContent: 'space-between',
  },
  heroText: {
    gap: Spacing.two,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    color: '#ffffff',
  },
  tagRow: {
    alignItems: 'flex-start',
    gap: Spacing.one + 2,
  },
  remarkPill: {
    flexShrink: 1,
    maxWidth: '100%',
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
  },
  remarkPillText: {
    color: '#ffffff',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    maxWidth: '100%',
    flexShrink: 1,
  },
  topMeta: {
    flexShrink: 1,
  },
  siteName: {
    flexShrink: 1,
  },
  body: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
    marginTop: -Spacing.two,
  },
  playWrap: {
    borderRadius: 12,
    shadowColor: Accent.start,
    shadowOpacity: 0.4,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  playButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one + 2,
    height: 38,
    borderRadius: 12,
    paddingHorizontal: Spacing.two + 2,
  },
  playText: {
    color: '#ffffff',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    flexShrink: 1,
  },
  card: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three + 2,
    gap: Spacing.two + 2,
  },
  recommendSection: {
    gap: Spacing.two,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  titleBar: {
    width: 4,
    height: 16,
    borderRadius: 2,
  },
  sectionTitle: {
    flex: 1,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  synopsis: {
    lineHeight: 22,
  },
  metaRow: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  metaLabel: {
    // 不固定宽度：按语言给 minWidth，标签过长时也不会折行
    flexShrink: 0,
  },
  metaValue: {
    flex: 1,
    lineHeight: 20,
  },
});
