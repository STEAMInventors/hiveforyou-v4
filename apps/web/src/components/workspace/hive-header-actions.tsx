"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type HiveHeaderSlots = {
  slot: HTMLElement | null;
  setSlot: (node: HTMLElement | null) => void;
  meta: ReactNode;
  setMeta: (meta: ReactNode) => void;
};

const HiveHeaderSlotsContext = createContext<HiveHeaderSlots | null>(null);

/** Title-row slot for Ask, and an optional meta line under the hive h1. */
export function HiveHeaderSlotsProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [meta, setMeta] = useState<ReactNode>(null);
  const value = useMemo(() => ({ slot, setSlot, meta, setMeta }), [slot, meta]);
  return <HiveHeaderSlotsContext.Provider value={value}>{children}</HiveHeaderSlotsContext.Provider>;
}

export function useHiveHeaderSlots(): HiveHeaderSlots | null {
  return useContext(HiveHeaderSlotsContext);
}

/** Where the title-row Ask button is portaled. Published after mount so hydration matches. */
export function HiveHeaderAskSlot({ className }: { className?: string }) {
  const setSlot = useContext(HiveHeaderSlotsContext)?.setSlot;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!setSlot) return;
    setSlot(ref.current);
    return () => setSlot(null);
  }, [setSlot]);
  return <div ref={ref} className={className} />;
}

/**
 * Puts `meta` under the hive title while this caller is mounted.
 * `signature` is the only dependency, so a new element with the same text does not loop.
 */
export function useHiveHeadMeta(signature: string, meta: ReactNode) {
  const slots = useContext(HiveHeaderSlotsContext);
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const setMeta = slots?.setMeta;
  useEffect(() => {
    if (!setMeta) return;
    if (!signature) {
      setMeta(null);
      return;
    }
    setMeta(metaRef.current);
    return () => setMeta(null);
  }, [setMeta, signature]);
}
