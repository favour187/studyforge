"use client";

import * as React from "react";

/**
 * Registers the service worker (public/sw.js) that makes repeat visits
 * instant on phones: content-hashed static assets are cached locally after
 * the first visit. Runs once, silently, and never blocks rendering.
 */
export function SwRegister() {
  React.useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onLoad = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* private mode / unsupported — the site works fine without it */
      });
    };
    // Fast connections can fire `load` BEFORE this effect runs (hydration
    // finishes after DCL, but the load event may already be gone) — in that
    // case register immediately, or the worker (PWA cache + push) never
    // installs at all.
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad, { once: true });
    // A tapped phone notification asks an already-open window to navigate.
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === "sf-navigate" && typeof e.data.url === "string") {
        window.location.href = e.data.url;
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("load", onLoad);
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, []);
  return null;
}
