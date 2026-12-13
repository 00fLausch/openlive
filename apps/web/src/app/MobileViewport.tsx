"use client";

import { useEffect } from "react";

/** Safari pans the visual viewport with the keyboard while fixed panels keep
 * their layout height. Fit them to the visible area until the keyboard closes. */
export function MobileViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = document.documentElement;
    const update = () => {
      const keyboard = viewport && window.innerHeight - viewport.height > 100;
      root.style.setProperty("--ol-visible-top", keyboard ? viewport.offsetTop + "px" : "0px");
      root.style.setProperty("--ol-visible-bottom", keyboard ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + "px" : "0px");
    };
    const prevent = (event: Event) => event.preventDefault();
    const pinch = (event: TouchEvent) => { if (event.touches.length > 1) prevent(event); };
    const wheel = (event: WheelEvent) => { if (event.ctrlKey) prevent(event); };
    const confirm = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && ["+", "-", "=", "0"].includes(event.key)) prevent(event);
      if (event.key === "Enter" && !event.isComposing && event.target instanceof HTMLInputElement &&
          matchMedia("(pointer: coarse)").matches) {
        const input = event.target;
        requestAnimationFrame(() => input.blur());
      }
    };
    const submit = () => {
      if (matchMedia("(pointer: coarse)").matches && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    };
    const ctrl = new AbortController();
    const opts = { signal: ctrl.signal, passive: false };
    document.addEventListener("gesturestart", prevent, opts);
    document.addEventListener("touchmove", pinch, opts);
    document.addEventListener("wheel", wheel, opts);
    document.addEventListener("keydown", confirm, opts);
    document.addEventListener("submit", submit, opts);
    viewport?.addEventListener("resize", update, opts);
    viewport?.addEventListener("scroll", update, opts);
    update();
    return () => ctrl.abort();
  }, []);
  return null;
}
