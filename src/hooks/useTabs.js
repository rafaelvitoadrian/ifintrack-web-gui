import { useCallback } from "react";
import { useStorage } from "./useStorage.js";
import { initialTabs, normalizeTabs, tabsReducer } from "../utils/tabs.js";

export function useTabs() {
  const [stored, setStored] = useStorage(
    "fintrack.tabs",
    initialTabs,
    "sessionStorage",
  );
  const state = normalizeTabs(stored);
  const dispatch = useCallback(
    (action) => setStored((previous) => tabsReducer(previous, action)),
    [setStored],
  );
  return {
    ...state,
    active: state.tabs.find((tab) => tab.id === state.activeId),
    dispatch,
  };
}
