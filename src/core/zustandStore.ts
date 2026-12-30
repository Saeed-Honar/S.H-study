import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { AppView, SyncState, ToastItem } from "../types";

export interface ScrubZustandState {
  storeVersion: number;
  activeView: AppView;
  theme: "light" | "dark";
  syncState: SyncState;
  isOffline: boolean;
  toastItems: ToastItem[];
  setSnapshot: (patch: Partial<ScrubZustandState>) => void;
  bumpVersion: () => void;
}

export const useScrubStore = create<ScrubZustandState>((set) => ({
  storeVersion: 0,
  activeView: "hub",
  theme: "light",
  syncState: "local",
  isOffline: typeof navigator !== "undefined" && navigator.onLine === false,
  toastItems: [],
  setSnapshot: (patch) => set((prev) => ({ ...prev, ...patch })),
  bumpVersion: () => set((prev) => ({ storeVersion: prev.storeVersion + 1 }))
}));

export const useActiveView = () => useScrubStore((s) => s.activeView);
export const useThemeMode = () => useScrubStore((s) => s.theme);
export const useSyncStatus = () =>
  useScrubStore(useShallow((s) => ({ syncState: s.syncState, isOffline: s.isOffline })));
export const useToastList = () => useScrubStore((s) => s.toastItems);
export const useReactiveVersion = () => useScrubStore((s) => s.storeVersion);
