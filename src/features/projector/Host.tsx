"use client";

import { useEffect, useState } from "react";
import styles from "./projector.module.css";

type Asset = { src: string; width: number; height: number };
export function Host({ expression = "neutral" }: { expression?: "welcoming" | "neutral" | "skeptical" | "delighted" | "sympathetic" }) {
  const [assets, setAssets] = useState<Record<string, Asset>>({});
  const [failed, setFailed] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/art/manifest.json", { signal: controller.signal }).then(r => r.ok ? r.json() : null).then(manifest => {
      if (manifest?.schemaVersion === 1 && manifest.assets && !controller.signal.aborted) setAssets(manifest.assets);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  const candidates = [`host.${expression}`, "host.neutral"];
  const asset = candidates.map(id => assets[id]).find(a => a && typeof a.src === "string" && a.src.startsWith("/art/") && !a.src.startsWith("//") && !failed.includes(a.src));
  return <div className={styles.host} aria-hidden="true">{asset &&
    // eslint-disable-next-line @next/next/no-img-element
    <img src={asset.src} alt="" width={256} height={256} onError={() => setFailed(old => [...old, asset.src])} />
  }</div>;
}
