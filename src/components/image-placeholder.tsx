import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { useTheme } from "@/hooks/use-theme";

const LOGO = require("@/assets/images/splash-icon.png");

/** 图片加载中的占位：logo 呼吸动画 */
export function ImagePlaceholder() {
  const colors = useTheme();
  const [opacity] = useState(() => new Animated.Value(0.25));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.8,
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.25,
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <View style={styles.fill} pointerEvents="none">
      <Animated.Image
        source={LOGO}
        resizeMode="contain"
        style={[styles.logo, { opacity, tintColor: colors.textSecondary }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  logo: {
    width: "34%",
    maxWidth: 56,
    aspectRatio: 1,
  },
});
