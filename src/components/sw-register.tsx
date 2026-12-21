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
    window.addEventListener("load", onLoad, { once: true });
    return () => window.removeEventListener("load", onLoad);
  }, []);
  return null;
}
