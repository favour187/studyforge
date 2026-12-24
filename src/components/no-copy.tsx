"use client";

import * as React from "react";

/**
 * Copy-protected content wrapper for the books library.
 *
 * The study guides and full texts are StudyForge's content (or public-domain
 * classics we host): block casual selection, copy, cut and right-click
 * "save/copy" on them. Determined users can always defeat client-side
 * protection — this is about not making ripping the content trivial.
 */
export function NoCopy({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const block = (e: Event) => {
      e.preventDefault();
      return false;
    };
    el.addEventListener("copy", block);
    el.addEventListener("cut", block);
    el.addEventListener("contextmenu", block);
    el.addEventListener("dragstart", block);
    return () => {
      el.removeEventListener("copy", block);
      el.removeEventListener("cut", block);
      el.removeEventListener("contextmenu", block);
      el.removeEventListener("dragstart", block);
    };
  }, []);

  return (
    <div ref={ref} className={className} style={{ userSelect: "none", WebkitUserSelect: "none" }}>
      {children}
    </div>
  );
}
