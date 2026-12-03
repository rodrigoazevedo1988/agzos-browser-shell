/**
 * 5.5 na casca: grupos de abas 2.0 (flag tab_groups_v2) e renomear guia (flag tab_rename).
 * Guarda os grupos fechados (seção `tabGroups`), migra as pilhas para grupos e liga o menu
 * principal › Grupos de abas. Fica fora de chrome.tsx só pelo tamanho; as regras puras
 * estão em tab-groups.ts e no reducer.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";

import type { TabGroupMenuAction } from "@/features/settings/menu";

import { moveStackToWindow } from "./commands";
import type { DesktopBridge } from "./desktop";
import type { FeatureFlags } from "./desktop-v48";
import { loadSection, onSectionSync, saveSection } from "./persistence/section-store";
import type { BrowserAction } from "./store/reducer";
import { orderTabs } from "./store/selectors";
import type { BrowserState } from "./store/state";
import {
  groupMenuEntries,
  parseSavedGroups,
  savedGroupOf,
  savedGroupsSection,
  withSavedGroup,
  withoutSavedGroup,
  type SavedTabGroup,
} from "./tab-groups";
import { isStack, type Tab } from "./types";

function newSavedGroupId() {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return random.toLowerCase().slice(0, 40);
}

async function loadSavedGroups(): Promise<SavedTabGroup[]> {
  return parseSavedGroups(await loadSection("tabGroups"));
}

/** Relê, aplica e grava (outra janela pode ter salvo no meio tempo). */
async function updateSavedGroups(
  change: (list: SavedTabGroup[]) => SavedTabGroup[],
): Promise<SavedTabGroup[] | null> {
  const next = change(await loadSavedGroups());
  return (await saveSection("tabGroups", savedGroupsSection(next))) ? next : null;
}

export function useV55Groups({
  desktop,
  flags,
  state,
  dispatch,
  setNotice,
}: {
  desktop: DesktopBridge | null;
  flags: FeatureFlags | null;
  state: BrowserState;
  dispatch: Dispatch<BrowserAction>;
  setNotice: (text: string) => void;
}) {
  // Na web não há flags: os dois recursos ficam ligados.
  const groupsV2 = !desktop || (flags?.tab_groups_v2 ?? true);
  const renameEnabled = !desktop || (flags?.tab_rename ?? true);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Pilhas (5.3) viram grupos ao ler (sessão restaurada, pilha vinda de outra janela).
  // Só depois de as flags chegarem: antes disso `groupsV2` vale o padrão (true) e uma pilha
  // adotada por uma janela nova viraria grupo mesmo com `tab_groups_v2` desligada.
  const flagsKnown = !desktop || flags !== null;
  const hasStacks = state.groups.some(isStack);
  useEffect(() => {
    if (flagsKnown && groupsV2 && hasStacks) dispatch({ type: "groups/from-stacks" });
  }, [flagsKnown, groupsV2, hasStacks, dispatch]);

  const [saved, setSaved] = useState<SavedTabGroup[]>([]);
  useEffect(() => {
    if (!groupsV2) return;
    let alive = true;
    void loadSavedGroups().then((list) => {
      if (alive) setSaved(list);
    });
    const off = onSectionSync("tabGroups", (value) => setSaved(parseSavedGroups(value)));
    return () => {
      alive = false;
      off();
    };
  }, [groupsV2]);
  const update = useCallback(async (change: (list: SavedTabGroup[]) => SavedTabGroup[]) => {
    const next = await updateSavedGroups(change);
    if (next) setSaved(next);
  }, []);

  /** "Fechar grupo": guarda nome, cor e páginas em Grupos de abas e fecha as guias. */
  const closeGroup = useCallback(
    (groupId: number) => {
      const current = stateRef.current;
      const group = current.groups.find((item) => item.id === groupId);
      if (!group) return;
      const entry = savedGroupOf(group, current.tabs, Date.now(), newSavedGroupId());
      dispatch({ type: "group/close", groupId });
      if (entry) void update((list) => withSavedGroup(list, entry));
    },
    [dispatch, update],
  );

  /** Ação do menu principal › Grupos de abas (`key`: "open:<id>" ou "saved:<id>"). */
  const onTabGroup = useCallback(
    (key: string, action: TabGroupMenuAction) => {
      const [kind, value = ""] = key.split(":");
      const current = stateRef.current;
      if (kind === "saved") {
        const entry = saved.find((item) => item.id === value);
        if (!entry) return;
        if (action === "open") {
          dispatch({
            type: "group/restore",
            title: entry.title,
            color: entry.color,
            pages: entry.pages,
            pinned: entry.pinned,
          });
        }
        if (action === "open" || action === "delete") {
          void update((list) => withoutSavedGroup(list, entry.id));
        }
        return;
      }
      const groupId = Number(value);
      const members = orderTabs(current.tabs.filter((tab) => tab.groupId === groupId));
      if (!members.length) return;
      switch (action) {
        case "focus":
          dispatch({ type: "tab/activate", id: members[0]!.id });
          return;
        case "close":
          closeGroup(groupId);
          return;
        case "delete":
          dispatch({ type: "group/close", groupId });
          return;
        case "window":
          moveStackToWindow({ state: current, dispatch, desktop }, groupId, null);
          return;
        default:
      }
    },
    [saved, dispatch, update, closeGroup, desktop],
  );

  // --- Renomear guia ---
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const renameTab = useCallback(
    (tabId: number) => {
      const tab = stateRef.current.tabs.find((item) => item.id === tabId);
      if (!tab) return;
      // Na barra vertical recolhida não há onde digitar: ela abre.
      if (
        stateRef.current.prefs.orientation === "vertical" &&
        stateRef.current.prefs.railCollapsed
      ) {
        dispatch({ type: "prefs/set", patch: { railCollapsed: false } });
      }
      setRenamingId(tabId);
    },
    [dispatch],
  );
  const onRenameEnd = useCallback(
    (tab: Tab, title: string | null) => {
      setRenamingId(null);
      if (title === null) return;
      dispatch({ type: "tab/rename", id: tab.id, title: title.trim() ? title : null });
    },
    [dispatch],
  );
  // A guia em edição fechou: a edição acaba.
  useEffect(() => {
    if (renamingId !== null && !state.tabs.some((tab) => tab.id === renamingId)) {
      setRenamingId(null);
    }
  }, [renamingId, state.tabs]);

  const menuEntries = groupsV2 ? groupMenuEntries(state.groups, state.tabs, saved) : [];

  return {
    groupsV2,
    renameEnabled,
    saved,
    menuEntries,
    closeGroup,
    onTabGroup,
    renamingId: renameEnabled ? renamingId : null,
    renameTab,
    onRenameEnd,
    notice: setNotice,
  };
}
