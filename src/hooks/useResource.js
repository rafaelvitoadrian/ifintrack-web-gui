import { useCallback, useEffect, useRef, useState } from "react";

export function useResource(loader, dependencies = [], enabled = true) {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({
    data: null,
    error: null,
    loading: enabled,
  });
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    let alive = true;
    setState({ data: null, error: null, loading: true });
    Promise.resolve()
      .then(() => loaderRef.current(controller.signal))
      .then(
        (data) => {
          if (alive) setState({ data, error: null, loading: false });
        },
        (error) => {
          if (alive) setState({ data: null, error, loading: false });
        },
      );
    return () => {
      alive = false;
      controller.abort();
    };
  }, [...dependencies, revision, enabled]);
  return { ...state, reload };
}
