import { useCallback, useEffect } from "react";

const gap = 6;
const edge = 8;

/**
 * Keeps an open popover beside its anchor and inside the visible screen: under
 * it, above it when there is more room, and scrolling when neither fits.
 * Returns `place` for the moment it opens.
 *  - `width`: pixels, or nothing to be as wide as the anchor at least;
 *  - `minHeight`: what it may take even if that covers the anchor.
 */
export function useAnchored(
  anchor,
  panel,
  open,
  { width, minHeight = 260 } = {},
) {
  const place = useCallback(() => {
    const element = panel.current;
    if (!anchor.current || !element) return;
    const box = anchor.current.getBoundingClientRect();
    // With an on-screen keyboard only this part of the window is visible.
    const view = window.visualViewport;
    const screen = {
      width: document.documentElement.clientWidth,
      height: view?.height ?? window.innerHeight,
    };
    const style = element.style;
    const most = screen.width - 2 * edge;
    if (width) style.width = Math.min(width, most) + "px";
    else {
      style.minWidth = Math.min(box.width, most) + "px";
      style.maxWidth = Math.min(Math.max(box.width, 360), most) + "px";
    }
    const natural =
      element.scrollHeight + element.offsetHeight - element.clientHeight;
    const below = screen.height - box.bottom - gap - edge;
    const above = box.top - gap - edge;
    const up = natural > below && above > below;
    const height = Math.min(
      natural,
      Math.max(up ? above : below, minHeight),
      screen.height - 2 * edge,
    );
    const top = up ? box.top - gap - height : box.bottom + gap;
    const clamp = (value, max) => Math.max(edge, Math.min(value, max - edge));
    Object.assign(style, {
      maxHeight: height + "px",
      top: clamp(top, screen.height - height) + "px",
      left: clamp(box.left, screen.width - element.offsetWidth) + "px",
    });
    element.dataset.placed = "";
  }, [anchor, panel, width, minHeight]);
  useEffect(() => {
    if (!open) return;
    place();
    const moved = (event) => {
      if (!panel.current?.contains(event.target)) place();
    };
    const view = window.visualViewport;
    window.addEventListener("resize", place);
    view?.addEventListener("resize", place);
    document.addEventListener("scroll", moved, true);
    return () => {
      window.removeEventListener("resize", place);
      view?.removeEventListener("resize", place);
      document.removeEventListener("scroll", moved, true);
    };
  }, [open, place, panel]);
  return place;
}
