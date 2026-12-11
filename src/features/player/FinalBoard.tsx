"use client";

import type { Snapshot } from "@/src/lib/game-types";
import { money } from "./presentation";

type Props = {
  snapshot: Snapshot;
  busy: boolean;
  replaying: boolean;
  connected: boolean;
  onReplay: () => void;
};

export function FinalBoard({ snapshot, busy, replaying, connected, onReplay }: Props) {
  const own = snapshot.me.participant_id;
  const byId = new Map(snapshot.roster.map((row) => [row.participant_id, row]));
  // Authoritative final results when present; otherwise the live roster totals.
  const rows = (snapshot.final?.results.length
    ? snapshot.final.results.map((row) => ({ participant_id: row.participant_id, rank: row.rank, total_cents: row.total_cents, nickname: byId.get(row.participant_id)?.nickname ?? "Pupusería", kind: byId.get(row.participant_id)?.kind }))
    : snapshot.roster.map((row) => ({ participant_id: row.participant_id, rank: row.rank, total_cents: row.total_cents, nickname: row.nickname, kind: row.kind as "human" | "computer" | undefined }))
  ).slice().sort((a, b) => a.rank - b.rank);
  const label = (row: (typeof rows)[number]) => `${row.nickname}${row.kind === "computer" ? " (computadora)" : ""}`;
  const champions = (snapshot.final?.champion_ids ?? []).map((id) => rows.find((row) => row.participant_id === id)).filter((row): row is (typeof rows)[number] => !!row);

  return <div className="pr-finished">
    <p className="pr-eyebrow">FIN DE LA PARTIDA</p>
    <h1>{champions.length === 0 ? "El comal quedó esperando" : champions.length > 1 ? "Corona compartida" : "La corona es de"}</h1>
    {champions.length > 0 && <p className="pr-final-money">{champions.map(label).join(", ")}</p>}
    <ol className="pr-ranking" aria-label="Clasificación final">{rows.map((row) => <li key={row.participant_id} className={row.participant_id === own ? "pr-is-me" : ""}>
      <span className="pr-rank"><span aria-hidden="true">{row.rank.toString().padStart(2, "0")}</span><span className="pr-sr-only">Puesto {row.rank}: </span></span>
      <span className="pr-name">{row.nickname}{rows.filter((entry) => entry.nickname === row.nickname).length > 1 && <span className="pr-name-discriminator"> · {row.participant_id.slice(-4)}</span>}{row.participant_id === own && <>{" "}<small>Vos</small></>}{row.kind === "computer" && <>{" "}<small>Computadora</small></>}</span>
      <strong>{money(row.total_cents)}</strong>
    </li>)}</ol>
    <button className="pr-primary" type="button" disabled={busy || !connected} onClick={onReplay}>{replaying ? "Entrando a la siguiente…" : "Otra vez"}<span aria-hidden="true">↗</span></button>
  </div>;
}
