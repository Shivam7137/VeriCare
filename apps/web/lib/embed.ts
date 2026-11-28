"use client";
import { useEffect, useState } from "react";

/**
 * True when this page is a panel inside another VeriCare page (the live showcase frames the
 * patient app, the nurse queue and the call monitor). Embedded panels drop their own sidebar and
 * demo bar: the host page has one of each. A page framed by another site (the pitch website
 * frames the showcase) is not a panel: it keeps its demo bar, since nothing else drives the demo.
 */
export function isEmbedded(): boolean {
  if (typeof window === "undefined" || window.self === window.top) return false;
  try {
    return window.parent.location.origin === window.location.origin;
  } catch {
    // A cross-origin parent throws on access: another site, so this page is the host.
    return false;
  }
}

export function useEmbedded(): boolean {
  const [embedded, setEmbedded] = useState(false);
  useEffect(() => {
    const inside = isEmbedded();
    setEmbedded(inside);
    // Marked after hydration (never in the server HTML) so CSS can style framed panels:
    // the patient app framed as a phone hides its desktop scrollbar (globals.css).
    if (inside) document.documentElement.dataset.embedded = "";
  }, []);
  return embedded;
}
