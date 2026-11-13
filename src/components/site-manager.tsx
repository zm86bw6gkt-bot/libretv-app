import { useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { testSite } from "@/api/client";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Accent, Gradients, Spacing } from "@/constants/theme";
import { useTranslation } from "@/i18n/provider";
import { useTheme } from "@/hooks/use-theme";
import { normalizeSiteInput } from "@/sites/normalize";
import type { VodSite } from "@/sites/types";
import { useSites } from "@/sites/use-sites";

const INPUT_BG = "#0A0C10";
const OK_COLOR = "#3FBF7F";
const ERR_COLOR = "#FF6B6B";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** 站点增删改/切换成功后回调（外部用它刷新自己的站点状态） */
  onChanged?: () => void;
}

export function SiteManager({ visible, onClose, onChanged }: Props) {
  const theme = useTheme();
  const { t } = useTranslation();
  const { sites, active, select, add, update, remove } = useSites();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const resetForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setName("");
    setUrl("");
    setMessage(null);
  };

  const startEdit = (site: VodSite) => {
    setEditingId(site.id);
    setName(site.name);
    setUrl(site.baseUrl);
    setMessage(null);
    setFormOpen(true);
  };

  const runTest = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const baseUrl = normalizeSiteInput(url);
      const probe: VodSite = { id: editingId ?? "probe", name, baseUrl };
      const result = await testSite(probe);
      setMessage({
        ok: true,
        text: t("sites.testOk", { format: result.format.toUpperCase(), total: result.total }),
      });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (editingId) {
        await update(editingId, { name: name.trim(), baseUrl: normalizeSiteInput(url) });
      } else {
        await add(name, url);
      }
      onChanged?.();
      resetForm();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = (site: VodSite) => {
    Alert.alert(t("common.delete"), t("sites.deleteConfirm", { name: site.name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () => {
          void remove(site.id).then(() => onChanged?.());
        },
      },
    ]);
  };

  const inputStyle = [
    styles.input,
    { color: theme.text, backgroundColor: INPUT_BG, borderColor: theme.border },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ThemedView style={styles.sheet}>
          {/* 拖拽把手 */}
          <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />

          <View style={styles.header}>
            <View>
              <ThemedText style={styles.headerTitle}>{t("sites.title")}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t("sites.count", { n: sites.length })} · {t("sites.setActive")}
              </ThemedText>
            </View>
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

          <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: Spacing.five }}>
            {sites.map((site) => {
              const isActive = active?.id === site.id;
              return (
                <Pressable
                  key={site.id}
                  onPress={() => void select(site.id).then(() => onChanged?.())}
                  style={[
                    styles.siteRow,
                    {
                      backgroundColor: theme.backgroundElement,
                      borderColor: isActive ? Accent.solid : theme.border,
                    },
                  ]}
                >
                  <View style={styles.siteInfo}>
                    <View style={styles.siteNameRow}>
                      {isActive ? <View style={styles.activeDot} /> : null}
                      <ThemedText style={styles.siteName} numberOfLines={1}>
                        {site.name}
                      </ThemedText>
                    </View>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {site.baseUrl}
                    </ThemedText>
                    <View style={styles.siteActions}>
                      <Pressable onPress={() => startEdit(site)} hitSlop={8}>
                        <ThemedText type="small" style={styles.editText}>
                          {t("common.edit")}
                        </ThemedText>
                      </Pressable>
                      <Pressable onPress={() => confirmDelete(site)} hitSlop={8}>
                        <ThemedText type="small" style={styles.deleteText}>
                          {t("common.delete")}
                        </ThemedText>
                      </Pressable>
                    </View>
                  </View>

                  {/* 是否参与全局搜索（不影响作为当前站点浏览） */}
                  <View style={styles.searchToggle}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t("sites.search")}
                    </ThemedText>
                    <Switch
                      value={site.searchable !== false}
                      onValueChange={(value) =>
                        void update(site.id, { searchable: value }).then(() => onChanged?.())
                      }
                      trackColor={{ false: theme.backgroundSelected, true: Accent.solid }}
                      thumbColor="#ffffff"
                    />
                  </View>
                </Pressable>
              );
            })}

            {formOpen ? (
              <View
                style={[
                  styles.form,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                ]}
              >
                <ThemedText style={styles.formTitle}>
                  {editingId ? t("sites.edit") : t("sites.add")}
                </ThemedText>

                <ThemedText type="small" themeColor="textSecondary">
                  {t("sites.name")}
                </ThemedText>
                <TextInput
                  placeholder={t("sites.namePlaceholder")}
                  placeholderTextColor={theme.textSecondary}
                  value={name}
                  onChangeText={setName}
                  style={inputStyle}
                />

                <ThemedText type="small" themeColor="textSecondary">
                  {t("sites.url")}
                </ThemedText>
                <TextInput
                  placeholder={t("sites.urlPlaceholder")}
                  placeholderTextColor={theme.textSecondary}
                  value={url}
                  onChangeText={setUrl}
                  autoCapitalize="none"
                  keyboardType="url"
                  style={inputStyle}
                />

                {message ? (
                  <ThemedText type="small" style={{ color: message.ok ? OK_COLOR : ERR_COLOR }}>
                    {message.text}
                  </ThemedText>
                ) : null}

                <View style={styles.formActions}>
                  <Pressable
                    onPress={() => void runTest()}
                    disabled={busy}
                    style={[styles.secondaryButton, { backgroundColor: theme.backgroundSelected }]}
                  >
                    <ThemedText type="small" style={styles.secondaryButtonText}>
                      {busy ? "…" : t("sites.test")}
                    </ThemedText>
                  </Pressable>
                  <Pressable onPress={() => void save()} disabled={busy} style={styles.saveWrap}>
                    <LinearGradient
                      colors={Gradients.primary}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.saveButton}
                    >
                      <ThemedText type="small" style={styles.saveButtonText}>
                        {t("common.save")}
                      </ThemedText>
                    </LinearGradient>
                  </Pressable>
                  <Pressable onPress={resetForm} style={styles.cancelButton}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t("common.cancel")}
                    </ThemedText>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                onPress={() => {
                  resetForm();
                  setFormOpen(true);
                }}
                style={[styles.addButton, { borderColor: Accent.solid }]}
              >
                <ThemedText type="smallBold" style={styles.addText}>
                  + {t("sites.add")}
                </ThemedText>
              </Pressable>
            )}

            <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
              {t("sites.hint")}
            </ThemedText>
          </ScrollView>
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
    maxHeight: "88%",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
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
  list: {
    marginTop: Spacing.half,
  },
  siteRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    padding: Spacing.three,
    marginBottom: Spacing.two + 2,
    borderWidth: 1,
    gap: Spacing.two,
  },
  searchToggle: {
    alignItems: "center",
    gap: Spacing.one,
  },
  siteInfo: {
    flex: 1,
    gap: Spacing.one,
  },
  siteNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Accent.solid,
  },
  siteName: {
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "700",
  },
  siteActions: {
    flexDirection: "row",
    gap: Spacing.three,
    marginTop: Spacing.one,
  },
  editText: {
    color: Accent.solid,
    fontWeight: "600",
  },
  deleteText: {
    color: ERR_COLOR,
    fontWeight: "600",
  },
  form: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.two,
    marginBottom: Spacing.two + 2,
  },
  formTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: "700",
    marginBottom: Spacing.one,
  },
  input: {
    height: 46,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 0,
    fontSize: 15,
    lineHeight: 20,
    textAlignVertical: "center",
  },
  formActions: {
    flexDirection: "row",
    gap: Spacing.two,
    alignItems: "center",
    marginTop: Spacing.one,
  },
  secondaryButton: {
    height: 42,
    paddingHorizontal: Spacing.three,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    fontWeight: "600",
  },
  saveWrap: {
    flex: 1,
    borderRadius: 999,
    overflow: "hidden",
  },
  saveButton: {
    height: 42,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  saveButtonText: {
    color: "#ffffff",
    fontWeight: "700",
  },
  cancelButton: {
    height: 42,
    paddingHorizontal: Spacing.two,
    alignItems: "center",
    justifyContent: "center",
  },
  addButton: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    paddingVertical: Spacing.three,
    alignItems: "center",
    marginBottom: Spacing.two + 2,
  },
  addText: {
    color: Accent.solid,
  },
  hint: {
    marginTop: Spacing.one,
    lineHeight: 18,
  },
});
