import { useMemo } from 'react';
import { browserTabs } from '../../constants/copy';
import { getGroup, getTab, groupTabs, type GroupMeta } from '../../utils/browser/tabs';
import type { useTabs } from './useTabs';

const G = browserTabs.groups;

type Notice = { message: string; actionLabel?: string; onAction?: () => void };

/** The group actions the Tabs list and the group page call, with their notices ("Deleted Work.", "Added to Work."). */
export function useGroupActions(tabs: ReturnType<typeof useTabs>, showNotice: (n: Notice, ms?: number) => void, undoMs: number) {
  const {
    ref, state, recent, getRecent, createGroup, closeGroup, deleteGroup, reopenGroup, forgetGroup, undoForget, undo,
    addToGroup, addToNewGroup, undoMove, updateGroup, moveInGroup,
    closeSelected, moveSelected, undoSelected,
  } = tabs;
  return useMemo(() => {
    const nameOf = (id: string | null) => {
      const s = ref.current;
      return (s && getGroup(s, id)?.name) || '';
    };
    // A sheet can deliver an earlier press after a close and Undo reused the same ids.
    const stillOpen = (id: string) => {
      const live = ref.current;
      if (!state || !live || !getGroup(state, id) || getGroup(state, id) !== getGroup(live, id)) return false;
      const before = groupTabs(state, id);
      const now = groupTabs(live, id);
      return before.length === now.length && before.every((tab, i) => tab === now[i]);
    };
    const stillSelected = (ids: string[]) => {
      const live = ref.current;
      return state && live && ids.every((id) => getTab(state, id) === getTab(live, id));
    };
    const stillClosed = (id: string) => recent.some((entry) => entry.group.id === id && getRecent().includes(entry));
    const offer = (message: string, onAction: () => void) => {
      showNotice({ message, actionLabel: browserTabs.undo, onAction }, undoMs);
    };
    const remove = (ids: string[]) => {
      if (!stillSelected(ids)) return;
      const result = moveSelected(ids, null);
      if (result) offer(G.ungrouped, () => undoSelected(result.undo));
    };
    return {
      recent,
      /** "New tab group": the group's id, or null at the tab cap (the cap notice shows). */
      createGroup(meta: GroupMeta): string | null {
        const r = createGroup(meta);
        if (r.result === 'cap') showNotice({ message: browserTabs.capNotice }, 4000);
        return r.groupId;
      },
      /** Closing keeps an eligible group in Recently closed, deleting it never does. */
      closeGroup(groupId: string): void {
        if (!stillOpen(groupId)) return;
        const name = nameOf(groupId);
        const u = closeGroup(groupId);
        if (u) offer(G.closed(name), () => undo(u));
      },
      reopenGroup(groupId: string): boolean {
        if (!stillClosed(groupId)) return false;
        const result = reopenGroup(groupId);
        if (result === 'cap') showNotice({ message: G.reopenCap }, 4000);
        return result === 'ok';
      },
      forgetGroup(groupId: string): void {
        if (!stillClosed(groupId)) return;
        const u = forgetGroup(groupId);
        if (!u) return;
        const name = u.previous.find((r) => r.group.id === groupId)?.group.name ?? '';
        offer(G.deleted(name), () => undoForget(u));
      },
      closeSelected(ids: string[]): boolean {
        if (!stillSelected(ids)) return false;
        const u = closeSelected(ids);
        if (!u) return false;
        offer(G.closedSelected(u.closed.length), () => undo(u));
        return true;
      },
      /** Return the destination, null after Ungroup, or false for a stale or invalid selection. */
      moveSelected(ids: string[], target: string | GroupMeta | null): string | null | false {
        if (!stillSelected(ids) || (typeof target === 'string' && !stillOpen(target))) return false;
        const result = moveSelected(ids, target);
        if (!result) return false;
        offer(result.groupId ? G.added(nameOf(result.groupId)) : G.ungrouped, () => undoSelected(result.undo));
        return result.groupId;
      },
      deleteGroup(groupId: string): void {
        if (!stillOpen(groupId)) return;
        const name = nameOf(groupId);
        const u = deleteGroup(groupId);
        if (u) offer(G.deleted(name), () => undo(u));
      },
      addToGroup(tabId: string, groupId: string): void {
        if (!stillSelected([tabId]) || !stillOpen(groupId)) return;
        const u = addToGroup(tabId, groupId);
        if (u) offer(G.added(nameOf(groupId)), () => undoMove(u));
      },
      addToNewGroup(tabId: string, meta: GroupMeta): void {
        if (!stillSelected([tabId])) return;
        const r = addToNewGroup(tabId, meta);
        if (!r.undo) return;
        const u = r.undo;
        offer(G.added(nameOf(r.groupId)), () => undoMove(u));
      },
      removeFromGroup(tabId: string) {
        remove([tabId]);
      },
      ungroup(groupId: string) {
        if (state && stillOpen(groupId)) remove(groupTabs(state, groupId).map(tab => tab.id));
      },
      updateGroup(groupId: string, meta: GroupMeta) {
        if (stillOpen(groupId)) updateGroup(groupId, meta);
      },
      moveInGroup(tabId: string, to: number) {
        const id = state && getTab(state, tabId)?.group;
        if (id && stillOpen(id)) moveInGroup(tabId, to);
      },
    };
  }, [
    ref, state, recent, getRecent, createGroup, closeGroup, deleteGroup, reopenGroup, forgetGroup, undoForget, undo,
    addToGroup, addToNewGroup, undoMove, updateGroup, moveInGroup,
    closeSelected, moveSelected, undoSelected, showNotice, undoMs,
  ]);
}

export type GroupActions = ReturnType<typeof useGroupActions>;
