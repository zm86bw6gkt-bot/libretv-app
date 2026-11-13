import { Ionicons } from "@expo/vector-icons";
import { Modal, Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Accent, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { SUPPORTED_LOCALES, type Locale } from "@/i18n/locales";
import { useTranslation } from "@/i18n/provider";

/** 语言名用各自的语言书写（惯例，不参与翻译） */
const LOCALE_LABEL: Record<Locale, string> = {
  en: "English",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
};

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** 界面语言切换面板：只影响 UI 文案，与内容语言无关 */
export function LanguageSheet({ visible, onClose }: Props) {
  const theme = useTheme();
  const { t, locale, setLocale } = useTranslation();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t("common.back")} />
        <ThemedView style={styles.sheet}>
          <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />

          <View style={styles.header}>
            <ThemedText style={styles.headerTitle}>{t("home.language")}</ThemedText>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              style={[styles.donePill, { backgroundColor: Accent.soft }]}
            >
              <ThemedText type="small" style={styles.doneText}>
                {t("common.done")}
              </ThemedText>
            </Pressable>
          </View>

          {SUPPORTED_LOCALES.map((item) => {
            const selected = item === locale;
            return (
              <Pressable
                key={item}
                onPress={() => {
                  setLocale(item);
                  onClose();
                }}
                style={[
                  styles.row,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: selected ? Accent.solid : theme.border,
                  },
                ]}
              >
                <ThemedText style={styles.rowLabel}>{LOCALE_LABEL[item]}</ThemedText>
                {selected ? <Ionicons name="checkmark-circle" size={20} color={Accent.solid} /> : null}
              </Pressable>
            );
          })}
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    marginTop: Spacing.two,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
  },
  headerTitle: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "800",
  },
  donePill: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  doneText: {
    color: Accent.solid,
    fontWeight: "700",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    marginBottom: Spacing.two + 2,
  },
  rowLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
  },
});
