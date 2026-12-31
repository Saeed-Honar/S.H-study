import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { AppView, SyncState, ToastItem } from "../types";

export interface ScrubZustandState {
  storeVersion: number;
  appVersion: number;
  chromeVersion: number;
  syncVersion: number;
  modalVersion: number;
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
  appVersion: 0,
  chromeVersion: 0,
  syncVersion: 0,
  modalVersion: 0,
  activeView: "hub",
  theme: "light",
  syncState: "local",
  isOffline: typeof navigator !== "undefined" && navigator.onLine === false,
  toastItems: [],
  setSnapshot: (patch) => set((prev) => ({ ...prev, ...patch })),
  bumpVersion: () => set((prev) => ({ storeVersion: prev.storeVersion + 1, appVersion: prev.appVersion + 1 }))
}));

export const useActiveView = () => useScrubStore((s) => s.activeView);
export const useThemeMode = () => useScrubStore((s) => s.theme);
export const useSyncStatus = () =>
  useScrubStore(useShallow((s) => ({ syncState: s.syncState, isOffline: s.isOffline })));
export const useToastList = () => useScrubStore((s) => s.toastItems);
export const useReactiveVersion = () => useScrubStore((s) => s.storeVersion);
export const useAppVersion = () => useScrubStore((s) => s.appVersion);
export const useChromeVersion = () => useScrubStore((s) => s.chromeVersion);
export const useModalVersion = () => useScrubStore((s) => s.modalVersion);
