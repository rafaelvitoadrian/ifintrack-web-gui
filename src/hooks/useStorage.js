import { useCallback, useEffect, useState } from "react";

export function useStorage(key, fallback, kind = "localStorage") {
  const [value, setValue] = useState(() => {
    try {
      const raw = window[kind].getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  });
  const setStored = useCallback(
    (update) =>
      setValue((previous) =>
        typeof update === "function" ? update(previous) : update,
      ),
    [],
  );
  useEffect(() => {
    try {
      window[kind].setItem(key, JSON.stringify(value));
    } catch {
      /* State still works without persistence. */
    }
  }, [key, kind, value]);
  useEffect(() => {
    const sync = (event) => {
      if (
        (event.key === key || event.key === null) &&
        event.storageArea === window[kind]
      ) {
        try {
          setValue(event.newValue ? JSON.parse(event.newValue) : fallback);
        } catch {
          setValue(fallback);
        }
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key, kind, fallback]);
  return [value, setStored];
}
