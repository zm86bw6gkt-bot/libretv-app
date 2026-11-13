import { Ionicons } from "@expo/vector-icons";
import * as Brightness from "expo-brightness";
import { useKeepAwake } from "expo-keep-awake";
import { LinearGradient } from "expo-linear-gradient";
import * as ScreenOrientation from "expo-screen-orientation";
import { StatusBar } from "expo-status-bar";
import {
  useVideoPlayer,
  VideoView,
  type ContentType,
  type VideoPlayerStatus,
  type VideoSource,
} from "expo-video";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { maybeShowInterstitial } from "@/ads/admob";
import type { Episode } from "@/api/types";
import { EpisodeGrid } from "@/components/episode-grid";
import { ThemedText } from "@/components/themed-text";
import { Accent, Gradients, Spacing } from "@/constants/theme";
import { warnDb } from "@/db";
import { getProgress, isResumableAt, recordPlay, saveProgress } from "@/db/watch-history";
import { useTranslation } from "@/i18n/provider";

/** timeUpdate 间隔：0.5 秒让进度条够顺滑；落库另外由 PROGRESS_SAVE_MS 节流到 10 秒 */
const PROGRESS_TICK_SECONDS = 0.5;
const PROGRESS_SAVE_MS = 10_000;
/** 播放中无操作后自动隐藏控制条的延时 */
const CONTROLS_HIDE_MS = 4000;
/** 左右滑动快进快退：划满整屏对应 90 秒；上下滑动调亮度：划满整屏高度对应 100% */
const SWIPE_SEEK_SECONDS = 90;
const SWIPE_THRESHOLD = 16;
/** 亮度最低压到 2%，避免滑到底直接黑屏看不清画面 */
const MIN_BRIGHTNESS = 0.02;
/** 拖动时限制原生亮度设置频率（每次都是跨桥调用） */
const BRIGHTNESS_APPLY_MS = 40;

function clamp01(value: number): number {
  return Math.min(Math.max(value, MIN_BRIGHTNESS), 1);
}

/** 个别机型的亮度接口不可写；失败静默，不影响播放 */
function applyBrightness(value: number): void {
  Brightness.setBrightnessAsync(clamp01(value)).catch(() => undefined);
}
/** 倍速档位 */
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function contentTypeFor(url: string): ContentType {
  if (/\.m3u8(\?|$)/i.test(url)) return "hls";
  if (/\.mpd(\?|$)/i.test(url)) return "dash";
  return "auto";
}

function lockTo(mode: "portrait" | "landscape"): void {
  void ScreenOrientation.lockAsync(
    mode === "portrait"
      ? ScreenOrientation.OrientationLock.PORTRAIT_UP
      : ScreenOrientation.OrientationLock.LANDSCAPE,
  ).catch(() => undefined);
}

/** 秒 → mm:ss（超过 1 小时补上 h:mm:ss） */
function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 1 → "1.0×"，1.25 → "1.25×" */
function formatRate(rate: number): string {
  return `${rate.toFixed(2).replace(/0$/, "")}×`;
}

interface SeekBarProps {
  /** 当前显示位置（拖动中为拖动位置） */
  value: number;
  duration: number;
  buffered: number;
  /** 拖动中持续回调；松手时回调 null */
  onScrub: (seconds: number | null) => void;
  onSeek: (seconds: number) => void;
}

/**
 * 自绘进度条：点击定位 + 横向拖动。
 * expo-video 的原生控件样式不可改，只能 nativeControls={false} 后自己画。
 */
function SeekBar({ value, duration, buffered, onScrub, onSeek }: SeekBarProps) {
  const [width, setWidth] = useState(0);

  /** 触摸点（相对进度条）→ 秒数 */
  const secondsAt = (x: number) => {
    if (width <= 0 || duration <= 0) return 0;
    return Math.min(Math.max(x / width, 0), 1) * duration;
  };

  const percent = duration > 0 ? Math.min(Math.max(value / duration, 0), 1) : 0;
  const bufferedPercent = duration > 0 ? Math.min(Math.max(buffered / duration, 0), 1) : 0;

  return (
    <View
      style={styles.seekHitArea}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(event) => onScrub(secondsAt(event.nativeEvent.locationX))}
      onResponderMove={(event) => onScrub(secondsAt(event.nativeEvent.locationX))}
      onResponderRelease={() => {
        if (duration > 0) onSeek(value);
        onScrub(null);
      }}
      onResponderTerminate={() => onScrub(null)}
    >
      <View style={styles.seekTrack}>
        <View style={[styles.seekBuffered, { width: `${bufferedPercent * 100}%` }]} />
        <LinearGradient
          colors={Gradients.primary}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.seekFill, { width: `${percent * 100}%` }]}
        >
          <View style={styles.seekThumb} />
        </LinearGradient>
      </View>
    </View>
  );
}

export interface PlayerOverlayProps {
  title: string;
  /** 当前播放源的全部剧集 */
  episodes: Episode[];
  initialIndex: number;
  siteDomain: string;
  vodId: string;
  /** 进「继续观看」时当海报用 */
  pic?: string;
  onClose: () => void;
}

/**
 * 详情页内的全屏播放浮层（xq.md #5：不需要独立播放页）。
 * 画面铺满整屏 + contentFit="contain"，9:16 竖屏短剧与 16:9 横屏剧集都能正确呈现。
 */
export function PlayerOverlay({
  title,
  episodes,
  initialIndex,
  siteDomain,
  vodId,
  pic = "",
  onClose,
}: PlayerOverlayProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const [current, setCurrent] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(episodes.length - 1, 0)),
  );
  const [source, setSource] = useState<VideoSource>(null);
  const [playError, setPlayError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [descending, setDescending] = useState(false);
  /** 视频画面是否为竖屏；null = 尺寸未知，保持竖屏不动 */
  const [videoPortrait, setVideoPortrait] = useState<boolean | null>(null);
  /** 自绘控制条：进度 / 时长 / 缓冲 / 播放中 / 拖动位置 / 是否显示 */
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  /** 倍速、倍速菜单、左右滑动的快进快退提示 */
  const [rate, setRate] = useState(1);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [swipeSeek, setSwipeSeek] = useState<{ target: number; delta: number } | null>(null);
  /** 上下滑动调节的亮度提示（0~1） */
  const [brightnessHint, setBrightnessHint] = useState<number | null>(null);
  /** 播放器状态：loading / readyToPlay / error，用来显示"加载中" */
  const [status, setStatus] = useState<VideoPlayerStatus>("idle");
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const list = episodes;
  const episode = list[current];
  const url = episode?.url ?? "";

  const ordered = useMemo(() => (descending ? [...list].reverse() : list), [list, descending]);

  useKeepAwake();

  const player = useVideoPlayer(source, (instance) => {
    // 只在创建时能改（react-hooks/immutability），默认 0 = 不发 timeUpdate 事件
    instance.timeUpdateEventInterval = PROGRESS_TICK_SECONDS;
  });

  const tracking = Boolean(siteDomain && vodId);
  const currentRef = useRef(current);
  const progressRef = useRef({ position: 0, duration: 0, lastSavedAt: 0, ticked: false });
  /** 待续播位置：源未就绪时 seek 无效，等 readyToPlay 再设 */
  const pendingSeek = useRef(0);
  /** 本集是否真的开始播放过：空源 / 换源瞬间 expo-video 也会发 playToEnd，用它挡掉误触发 */
  const startedRef = useRef(false);

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  /* ---------------- 自绘控制条 ---------------- */

  // 播放状态 → 播放/暂停按钮、自动隐藏
  useEffect(() => {
    const subscription = player.addListener("playingChange", ({ isPlaying }) => {
      if (isPlaying) startedRef.current = true;
      setPlaying(isPlaying);
    });
    return () => subscription.remove();
  }, [player]);

  // 进度条 / 时间文案跟随 timeUpdate 刷新；选集面板展开时不刷新，省掉无谓重渲染
  useEffect(() => {
    const subscription = player.addListener("timeUpdate", ({ currentTime, bufferedPosition }) => {
      if (panelOpen) return;
      setPosition(currentTime);
      setBuffered(bufferedPosition);
      setDuration(player.duration);
    });
    return () => subscription.remove();
  }, [player, panelOpen]);

  // 播放中无操作 4 秒自动收起控制条；暂停 / 面板展开 / 拖动中 / 倍速菜单打开时保持常显
  useEffect(() => {
    if (!controlsVisible || !playing || panelOpen || scrubbing || speedOpen) return;
    const timer = setTimeout(() => setControlsVisible(false), CONTROLS_HIDE_MS);
    return () => clearTimeout(timer);
  }, [controlsVisible, playing, panelOpen, scrubbing, speedOpen]);

  const seekTo = useCallback(
    (seconds: number) => {
      const target = Math.min(Math.max(seconds, 0), player.duration || seconds);
      setPosition(target);
      // 不允许直接写 player.currentTime（react-hooks/immutability），用相对跳转等价实现
      player.seekBy(target - player.currentTime);
    },
    [player],
  );

  const handleScrub = useCallback((seconds: number | null) => {
    setScrub(seconds);
    setScrubbing(seconds !== null);
  }, []);

  const changeRate = useCallback(
    (next: number) => {
      // expo-video 只暴露 playbackRate 属性，没有 setPlaybackRate 方法，改倍速只能赋值
      // eslint-disable-next-line react-hooks/immutability
      player.playbackRate = next;
      setRate(next);
      setSpeedOpen(false);
    },
    [player],
  );

  /**
   * 画面手势态：只在事件回调里读写 ref，避免拖动时反复重渲染。
   * mode 在位移首次超过阈值时按主方向锁定，中途不会从快进跳到调亮度。
   */
  const swipe = useRef({
    startX: 0,
    startY: 0,
    startPosition: 0,
    target: 0,
    startBrightness: 1,
    mode: null as "seek" | "brightness" | null,
  });
  /** 屏幕亮度真值：进出播放器时同步，拖动时作为基线 */
  const brightnessRef = useRef(1);
  /** 进入播放器时的亮度；用户调过才在退出时还原 */
  const initialBrightness = useRef<number | null>(null);
  const brightnessTouched = useRef(false);
  const lastBrightnessAt = useRef(0);

  // 进入播放器时读一次当前亮度；退出时若用户动过就还原，别把系统亮度改坏
  useEffect(() => {
    let cancelled = false;
    Brightness.getBrightnessAsync()
      .then((value) => {
        if (cancelled) return;
        brightnessRef.current = clamp01(value);
        initialBrightness.current = brightnessRef.current;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      const initial = initialBrightness.current;
      if (brightnessTouched.current && initial !== null) applyBrightness(initial);
      brightnessTouched.current = false;
      initialBrightness.current = null;
    };
  }, []);

  const onSurfaceGrant = (pageX: number, pageY: number) => {
    const gesture = swipe.current;
    gesture.startX = pageX;
    gesture.startY = pageY;
    gesture.startPosition = player.currentTime;
    gesture.target = player.currentTime;
    gesture.startBrightness = brightnessRef.current;
    gesture.mode = null;
  };

  const onSurfaceMove = (pageX: number, pageY: number) => {
    const gesture = swipe.current;
    const dx = pageX - gesture.startX;
    const dy = pageY - gesture.startY;

    if (!gesture.mode) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD) return;
      // 横向为主 = 快进快退，纵向为主 = 调亮度
      gesture.mode = Math.abs(dx) >= Math.abs(dy) ? "seek" : "brightness";
      if (gesture.mode === "brightness") brightnessTouched.current = true;
    }

    if (gesture.mode === "brightness") {
      // 向上滑变亮，划满整屏高度对应 100%
      const span = screenHeight > 0 ? screenHeight : 1;
      const next = clamp01(gesture.startBrightness - dy / span);
      brightnessRef.current = next;
      setBrightnessHint(next);
      const now = Date.now();
      if (now - lastBrightnessAt.current >= BRIGHTNESS_APPLY_MS) {
        lastBrightnessAt.current = now;
        applyBrightness(next);
      }
      return;
    }

    const total = player.duration;
    if (total <= 0) return;
    const span = screenWidth > 0 ? screenWidth : 1;
    const target = Math.min(
      Math.max(gesture.startPosition + (dx / span) * SWIPE_SEEK_SECONDS, 0),
      total,
    );
    gesture.target = target;
    setSwipeSeek({ target, delta: target - gesture.startPosition });
    // 联动底部进度条，松手前不真正 seek
    handleScrub(target);
  };

  /** committed=false 表示手势被系统打断，不跳转也不切换控制条 */
  const onSurfaceRelease = (committed: boolean) => {
    const gesture = swipe.current;
    const mode = gesture.mode;
    gesture.mode = null;
    if (mode === "brightness") {
      setBrightnessHint(null);
      // 拖动中可能被节流跳过，松手时补一次最终值
      if (committed) applyBrightness(brightnessRef.current);
      return;
    }
    if (mode === "seek") {
      setSwipeSeek(null);
      handleScrub(null);
      if (committed) seekTo(gesture.target);
      return;
    }
    if (committed) {
      // 收起控制条时顺手关掉倍速菜单，避免下次展开时它还挂着
      setSpeedOpen(false);
      setControlsVisible((shown) => !shown);
    }
  };

  /* ---------------- 方向（竖屏 / 横屏） ---------------- */

  // 卸载（关闭浮层）时立刻恢复竖屏
  useEffect(() => () => lockTo("portrait"), []);

  // 自动按视频尺寸判定；尺寸未知时保持竖屏（宁可不动，也不要把竖屏内容强行横屏）
  const targetMode: "portrait" | "landscape" = videoPortrait === false ? "landscape" : "portrait";

  useEffect(() => {
    lockTo(targetMode);
  }, [targetMode]);

  /* ---------------- 进度与续播 ---------------- */

  /** 落库；ticked=false（刚进来就退出）时不写，避免覆盖已有进度 */
  const saveNow = useCallback(
    (force: boolean) => {
      if (!tracking || !progressRef.current.ticked) return;
      const { position, duration, lastSavedAt } = progressRef.current;
      if (!force && Date.now() - lastSavedAt < PROGRESS_SAVE_MS) return;
      progressRef.current.lastSavedAt = Date.now();
      void saveProgress({
        site: siteDomain,
        vodId,
        episodeIndex: currentRef.current,
        position,
        duration,
      }).catch((e: unknown) => warnDb("保存进度", e));
    },
    [tracking, siteDomain, vodId],
  );

  const applyPendingSeek = useCallback(() => {
    if (player.status !== "readyToPlay") return;
    const at = pendingSeek.current;
    if (at <= 0) return;
    pendingSeek.current = 0;
    // 不允许直接写 player.currentTime（react-hooks/immutability），用相对跳转等价实现
    player.seekBy(at - player.currentTime);
  }, [player]);

  const close = useCallback(() => {
    saveNow(true);
    void maybeShowInterstitial();
    onClose();
  }, [saveNow, onClose]);

  // Android 返回键：先收倍速菜单 / 选集面板，再关浮层
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (speedOpen) {
        setSpeedOpen(false);
        return true;
      }
      if (panelOpen) {
        setPanelOpen(false);
        return true;
      }
      close();
      return true;
    });
    return () => sub.remove();
  }, [panelOpen, speedOpen, close]);

  // 每 PROGRESS_TICK_SECONDS 秒收一次时间点，够 PROGRESS_SAVE_MS 才落库
  useEffect(() => {
    if (!tracking) return;
    const subscription = player.addListener("timeUpdate", ({ currentTime }) => {
      progressRef.current.position = currentTime;
      progressRef.current.duration = player.duration;
      progressRef.current.ticked = true;
      saveNow(false);
    });
    return () => subscription.remove();
  }, [tracking, player, saveNow]);

  // 登记当前集（主键含 episode_index）
  useEffect(() => {
    if (!tracking) return;
    void recordPlay({
      site: siteDomain,
      vodId,
      name: title,
      pic,
      episodeIndex: current,
      episodeName: list[current]?.name ?? "",
    }).catch((e: unknown) => warnDb("记录播放", e));
  }, [tracking, siteDomain, vodId, title, pic, current, list]);

  // 续播：该集看过一段且未接近结尾才 seek
  useEffect(() => {
    if (!tracking) return;
    let cancelled = false;
    getProgress(siteDomain, vodId, current)
      .then((saved) => {
        if (cancelled || !saved) return;
        if (!isResumableAt(saved.position, saved.duration)) return;
        pendingSeek.current = saved.position;
        applyPendingSeek();
      })
      .catch((e: unknown) => warnDb("读取播放进度", e));
    return () => {
      cancelled = true;
    };
  }, [tracking, siteDomain, vodId, current, applyPendingSeek]);

  // 切集 / 卸载时兜底把最后一次进度写回
  useEffect(() => () => saveNow(true), [saveNow]);

  // 换集：直接切源。
  // 无地址的那一集由 selectEpisode 负责清源，这里不重复 setState
  useEffect(() => {
    if (!url) return;
    setSource({ uri: url, contentType: contentTypeFor(url) });
  }, [url, current]);

  // 切源完成后自动播放（本 effect 注册在 useVideoPlayer 内部 effect 之后，切源指令先入队）
  useEffect(() => {
    if (!source) return;
    player.play();
  }, [source, player]);

  useEffect(() => {
    const subscription = player.addListener("statusChange", (payload) => {
      setStatus(payload.status);
      if (payload.status === "readyToPlay") {
        // 恢复正常播放后把失败提示收掉
        setPlayError(null);
        applyPendingSeek();
      }
      if (payload.status === "error") {
        // 原生报错（SSLHandshakeException、Source error 之类）只进日志，界面统一用可读文案
        setPlayError(t("player.playFailed"));
      }
    });
    return () => subscription.remove();
  }, [player, applyPendingSeek, t]);

  // 视频实际画面尺寸 → 方向自动判定的依据
  useEffect(() => {
    const subscription = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks[0]?.size;
      setVideoPortrait(size ? size.height > size.width : null);
    });
    return () => subscription.remove();
  }, [player]);

  /**
   * 切集：进度从 0 重新计。
   * `ticked: false` 是护栏：新的一集还没产生任何 timeUpdate 前退出，不能把 0 写回库，
   * 否则该集之前存下的续播位置会被抹掉（saveNow 只在 ticked 时才落盘）。
   */
  const selectEpisode = useCallback(
    (next: number) => {
      // 先把当前集进度强制落库：落库是 10 秒节流的，直接重置 progressRef 会丢掉最后一小段，
      // 下次进来续播位置会比实际早十几秒。必须在改 currentRef 之前调用。
      saveNow(true);
      // 立即同步，避免连播事件连发时按旧索引再跳一次
      currentRef.current = next;
      startedRef.current = false;
      // 上一集的待续播位置必须作废：新集没看过时 getProgress 返回 null，不会覆盖它，
      // 留着就会把新集 seek 到上一集的位置，并把那个位置写进观看记录
      pendingSeek.current = 0;
      setCurrent(next);
      setPlayError(null);
      if (!list[next]?.url) setSource(null);
      progressRef.current = { position: 0, duration: 0, lastSavedAt: 0, ticked: false };
      setPosition(0);
      setBuffered(0);
      setDuration(0);
      setScrub(null);
      setPanelOpen(false);
    },
    [list, saveNow],
  );

  // 播完自动下一集；已是最后一集（或电影单集）则自动退出播放器
  useEffect(() => {
    const subscription = player.addListener("playToEnd", () => {
      // 本集没真正播过就忽略：建播放器 / 换源时会误发一次 playToEnd
      if (!startedRef.current) return;
      const next = currentRef.current + 1;
      if (next >= list.length) {
        close();
        return;
      }
      selectEpisode(next);
    });
    return () => subscription.remove();
  }, [player, list, selectEpisode, close]);

  const statusText = url ? null : t("player.noUrl");
  const showError = url && playError ? playError : null;
  /** 地址解析中 / 首帧未就绪 / 缓冲中：显示"加载中"，不要只有黑屏 */
  const loading = Boolean(url) && !showError && (status !== "readyToPlay" || !source);
  /** 拖动中显示拖动位置，松手后回到真实进度 */
  const displayPosition = scrub ?? position;

  return (
    <View style={styles.container}>
      {/* 横屏全屏时隐藏系统状态栏，竖屏保留；退出浮层后自动恢复 */}
      <StatusBar hidden={targetMode === "landscape"} animated />

      {/* 视频层铺满整屏：9:16 竖屏占满高度、16:9 横屏上下留黑边，共用一套容器 */}
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        /* 原生控件样式不可改（iOS/Android 各画一套），关掉后完全自绘 */
        nativeControls={false}
        contentFit="contain"
      />

      {/* 画面手势：轻触显示 / 收起控制条，左右滑动快进快退，上下滑动调亮度 */}
      <View
        style={StyleSheet.absoluteFill}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(event) =>
          onSurfaceGrant(event.nativeEvent.pageX, event.nativeEvent.pageY)
        }
        onResponderMove={(event) => onSurfaceMove(event.nativeEvent.pageX, event.nativeEvent.pageY)}
        onResponderRelease={() => onSurfaceRelease(true)}
        onResponderTerminate={() => onSurfaceRelease(false)}
      />

      {/* 控制条显示时给上下压暗，保证白字可读 */}
      {controlsVisible ? (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.62)", "rgba(0,0,0,0)"]}
            style={styles.topScrim}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.78)"]}
            style={styles.bottomScrim}
          />
        </>
      ) : null}

      {statusText ? (
        <View style={styles.centerOverlay} pointerEvents="none">
          <ThemedText type="small" style={styles.overlayText}>
            {statusText}
          </ThemedText>
        </View>
      ) : null}
      {/* 加载中：转圈 + 文案，避免长时间黑屏让人以为卡死 */}
      {loading ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator color="#ffffff" />
          <ThemedText type="small" style={styles.loadingText}>
            {t("common.loading")}
          </ThemedText>
        </View>
      ) : null}

      {/* 播放失败：从底部提示，且不显示原生报错原文 */}
      {showError ? (
        <View
          pointerEvents="none"
          style={[styles.noticeWrap, { bottom: insets.bottom + Spacing.six + Spacing.five }]}
        >
          <View style={styles.noticeBubble}>
            <Ionicons name="alert-circle-outline" size={15} color="#FFC9C9" />
            <ThemedText type="small" style={styles.noticeText}>
              {showError}
            </ThemedText>
          </View>
        </View>
      ) : null}

      {/* 上下滑动时的亮度提示：百分比 + 迷你进度条 */}
      {brightnessHint !== null ? (
        <View
          pointerEvents="none"
          style={[styles.seekHintWrap, { top: insets.top + Spacing.six }]}
        >
          <View style={[styles.seekHintBubble, styles.hintRow]}>
            <Ionicons name="sunny" size={16} color="#ffffff" />
            <ThemedText style={styles.seekHintTime}>
              {Math.round(brightnessHint * 100)}%
            </ThemedText>
            <View style={styles.brightnessTrack}>
              <View style={[styles.brightnessFill, { width: `${brightnessHint * 100}%` }]} />
            </View>
          </View>
        </View>
      ) : null}

      {/* 左右滑动时的快进 / 快退目标提示 */}
      {swipeSeek ? (
        <View
          pointerEvents="none"
          style={[styles.seekHintWrap, { top: insets.top + Spacing.six }]}
        >
          <View style={styles.seekHintBubble}>
            <ThemedText style={styles.seekHintTime}>{formatTime(swipeSeek.target)}</ThemedText>
            <ThemedText type="small" style={styles.seekHintDelta}>
              {swipeSeek.delta >= 0 ? "+" : "-"}
              {formatTime(Math.abs(swipeSeek.delta))}
            </ThemedText>
          </View>
        </View>
      ) : null}

      {/* 顶部：返回 + 标题（贴合安全区，竖屏刘海/横屏挖孔都不裁切） */}
      {controlsVisible ? (
        <View
          style={[styles.topBar, { paddingTop: insets.top + Spacing.two }]}
          pointerEvents="box-none"
        >
          <Pressable
            onPress={close}
            hitSlop={8}
            accessibilityLabel={t("common.back")}
            style={styles.roundButton}
          >
            <Ionicons name="chevron-back" size={22} color="#ffffff" />
          </Pressable>

          <ThemedText style={styles.title} numberOfLines={1}>
            {title || t("player.title")}
          </ThemedText>

          {/* 当前集信息放右上角 */}
          {episode && list.length > 1 ? (
            <LinearGradient
              colors={Gradients.primary}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.episodePill}
            >
              <ThemedText style={styles.episodePillText} numberOfLines={1}>
                {episode.name} · {current + 1}/{list.length}
              </ThemedText>
            </LinearGradient>
          ) : null}
        </View>
      ) : null}

      {/* 中部：后退 10s / 播放暂停 / 前进 10s（加载中与选集面板展开时不挡内容） */}
      {controlsVisible && !panelOpen && !loading ? (
        <View style={styles.centerControls} pointerEvents="box-none">
          <Pressable
            onPress={() => seekTo(displayPosition - 10)}
            hitSlop={8}
            accessibilityLabel={t("player.backward10")}
            style={styles.roundButton}
          >
            <Ionicons name="play-back" size={20} color="#ffffff" />
          </Pressable>

          <Pressable
            onPress={() => (playing ? player.pause() : player.play())}
            hitSlop={8}
            accessibilityLabel={playing ? t("player.pause") : t("player.play")}
            style={styles.playButton}
          >
            <Ionicons
              name={playing ? "pause" : "play"}
              size={30}
              color="#ffffff"
              style={playing ? undefined : styles.playIconNudge}
            />
          </Pressable>

          <Pressable
            onPress={() => seekTo(displayPosition + 10)}
            hitSlop={8}
            accessibilityLabel={t("player.forward10")}
            style={styles.roundButton}
          >
            <Ionicons name="play-forward" size={20} color="#ffffff" />
          </Pressable>
        </View>
      ) : null}

      {/* 底部：进度条 + 时间，倍速 / 选集贴右下角 */}
      {controlsVisible && !panelOpen ? (
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + Spacing.three }]}>
          {/* 倍速菜单浮在控制条上方，撑开高度不会顶动进度条 */}
          {speedOpen ? (
            <View style={styles.speedMenu}>
              {PLAYBACK_RATES.map((option) => {
                const active = option === rate;
                return (
                  <Pressable
                    key={option}
                    onPress={() => changeRate(option)}
                    hitSlop={4}
                    accessibilityLabel={formatRate(option)}
                    style={[styles.speedChip, active ? styles.speedChipActive : null]}
                  >
                    <ThemedText
                      type="small"
                      style={[styles.speedChipText, active ? styles.speedChipTextActive : null]}
                    >
                      {formatRate(option)}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View style={styles.seekRow}>
            <ThemedText type="small" style={styles.timeText}>
              {formatTime(displayPosition)}
            </ThemedText>
            <SeekBar
              value={displayPosition}
              duration={duration}
              buffered={buffered}
              onScrub={handleScrub}
              onSeek={seekTo}
            />
            <ThemedText type="small" style={styles.timeText}>
              {formatTime(duration)}
            </ThemedText>
          </View>

          <View style={styles.bottomActions}>
            <Pressable
              onPress={() => setSpeedOpen((open) => !open)}
              hitSlop={8}
              accessibilityLabel={formatRate(rate)}
              style={[styles.episodeButton, speedOpen ? styles.actionButtonActive : null]}
            >
              <Ionicons name="speedometer-outline" size={16} color="#ffffff" />
              <ThemedText type="small" style={styles.episodeButtonText}>
                {formatRate(rate)}
              </ThemedText>
            </Pressable>

            {list.length > 1 ? (
              <Pressable
                onPress={() => setPanelOpen((open) => !open)}
                hitSlop={8}
                accessibilityLabel={t("player.episodes")}
                style={styles.episodeButton}
              >
                <Ionicons name="list" size={17} color="#ffffff" />
                <ThemedText type="small" style={styles.episodeButtonText}>
                  {t("player.episodes")}
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {panelOpen ? (
        <View
          style={[
            styles.panel,
            {
              paddingBottom: insets.bottom + Spacing.four,
              // 横屏高度紧张，留出更多视口给画面
              maxHeight: targetMode === "landscape" ? "55%" : "40%",
            },
          ]}
        >
          <View style={styles.panelHead}>
            <LinearGradient colors={Gradients.primary} style={styles.titleBar} />
            <ThemedText style={styles.panelTitle}>{t("player.episodes")}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {current + 1} / {list.length}
            </ThemedText>
            <Pressable
              onPress={() => setDescending((value) => !value)}
              hitSlop={8}
              accessibilityLabel={descending ? t("player.ascending") : t("player.descending")}
              style={styles.sortChip}
            >
              <Ionicons name="swap-vertical" size={14} color="#8B919C" />
              <ThemedText type="small" themeColor="textSecondary">
                {descending ? t("player.ascending") : t("player.descending")}
              </ThemedText>
            </Pressable>
            {/* 面板展开时底部控制条会被遮住，这里给一个显式关闭入口 */}
            <Pressable
              onPress={() => setPanelOpen(false)}
              hitSlop={8}
              accessibilityLabel={t("common.back")}
              style={styles.panelClose}
            >
              <Ionicons name="close" size={18} color="#8B919C" />
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            <EpisodeGrid
              episodes={ordered}
              activeIndex={descending ? list.length - 1 - current : current}
              onSelect={(_, next) => selectEpisode(descending ? list.length - 1 - next : next)}
            />
          </ScrollView>
        </View>
      ) : null}

      {list.length === 0 ? (
        <View style={styles.centerOverlay} pointerEvents="none">
          <ThemedText type="small" style={styles.overlayText}>
            {t("player.noEpisodes")}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#000000",
    zIndex: 20,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.four,
  },
  noticeWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    zIndex: 25,
  },
  noticeBubble: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one + 2,
    maxWidth: "90%",
    backgroundColor: "rgba(0,0,0,0.78)",
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.14)",
  },
  noticeText: {
    color: "#ffffff",
    flexShrink: 1,
  },
  overlayText: {
    color: "#ffffff",
    textAlign: "center",
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
  },
  loadingText: {
    color: "rgba(255,255,255,0.82)",
  },
  topScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 220,
  },
  centerControls: {
    ...StyleSheet.absoluteFill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.five,
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  /** play 图标的视觉重心偏左，往右挪 3px 才居中 */
  playIconNudge: {
    marginLeft: 3,
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  roundButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(0,0,0,0.5)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flex: 1,
    color: "#ffffff",
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "700",
  },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  seekRow: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  timeText: {
    color: "rgba(255,255,255,0.86)",
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  /** 进度条的可触区比轨道高，方便点按 */
  seekHitArea: {
    flex: 1,
    height: 32,
    justifyContent: "center",
  },
  seekTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.24)",
  },
  seekBuffered: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.36)",
  },
  seekFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 2,
    justifyContent: "center",
  },
  seekThumb: {
    position: "absolute",
    right: -6,
    top: -4,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#ffffff",
  },
  /** 顶部右上的当前集胶囊：限宽，避免把标题挤没 */
  episodePill: {
    maxWidth: "45%",
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two - 1,
  },
  /** 底部右侧操作区：贴满整行后让倍速 / 选集按钮靠右 */
  bottomActions: {
    alignSelf: "stretch",
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: Spacing.two,
  },
  /** 倍速菜单：浮在控制条上边缘，不影响进度条位置 */
  speedMenu: {
    position: "absolute",
    right: 0,
    bottom: "100%",
    marginBottom: Spacing.two,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    padding: Spacing.one,
    borderRadius: 999,
    backgroundColor: "rgba(8,9,12,0.92)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
  },
  speedChip: {
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 999,
  },
  speedChipActive: {
    backgroundColor: Accent.soft,
  },
  speedChipText: {
    color: "rgba(255,255,255,0.78)",
  },
  speedChipTextActive: {
    color: "#ffffff",
    fontWeight: "700",
  },
  actionButtonActive: {
    backgroundColor: Accent.soft,
    borderColor: Accent.solid,
  },
  seekHintWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  seekHintBubble: {
    minWidth: 108,
    alignItems: "center",
    gap: 2,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
    backgroundColor: "rgba(0,0,0,0.78)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.12)",
  },
  seekHintTime: {
    color: "#ffffff",
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  seekHintDelta: {
    color: "rgba(255,255,255,0.82)",
    fontVariant: ["tabular-nums"],
  },
  /** 亮度提示：图标 + 百分比 + 进度条排成一行 */
  hintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  brightnessTrack: {
    width: 88,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.24)",
    overflow: "hidden",
  },
  brightnessFill: {
    height: "100%",
    borderRadius: 2,
    backgroundColor: "#ffffff",
  },
  episodePillText: {
    color: "#ffffff",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
  },
  episodeButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
  },
  episodeButtonText: {
    color: "#ffffff",
    fontWeight: "600",
  },
  panel: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(8,9,12,0.96)",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    gap: Spacing.three,
  },
  panelHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  titleBar: {
    width: 4,
    height: 16,
    borderRadius: 2,
  },
  panelTitle: {
    flex: 1,
    color: "#ffffff",
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "700",
  },
  sortChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
  },
  panelClose: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
});
