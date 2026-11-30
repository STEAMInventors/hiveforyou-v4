"use client";

import { useEffect, useState } from "react";

import { HiveMarkGraphic } from "@/components/HiveMarkGraphic";
import { OPENING_COOKIE, openingHoldMs } from "@/lib/auth/opening-hive";

/** Paints before hydration so the handoff from sign-in is not a white flash. */
export function OpeningHiveScript() {
  const script = `(function(){try{if(document.cookie.indexOf("${OPENING_COOKIE}=")<0)return;if(document.getElementById("hive-opening"))return;var el=document.createElement("div");el.id="hive-opening";el.setAttribute("role","status");el.className="hive-opening-screen";el.textContent="Opening your hive…";document.documentElement.appendChild(el);}catch(e){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}

/**
 * Replaces the early cover with the animated mark, then removes it as soon as
 * this page is ready. A ready page is not held for the 1.2s cap.
 */
export function OpeningHiveGate() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const pending = document.cookie.includes(`${OPENING_COOKIE}=`) || Boolean(document.getElementById("hive-opening"));
    if (!pending) return;
    setShow(true);
    const hold = openingHoldMs(true);
    const timer = window.setTimeout(() => {
      document.getElementById("hive-opening")?.remove();
      document.cookie = `${OPENING_COOKIE}=; Max-Age=0; path=/`;
      setShow(false);
    }, hold);
    return () => window.clearTimeout(timer);
  }, []);

  if (!show) return null;

  return (
    <div className="hive-opening-screen" role="status">
      <HiveMarkGraphic animate heightPx={40} />
      <p className="m-0 font-brand text-[18px] font-semibold text-ink">Opening your hive…</p>
    </div>
  );
}
