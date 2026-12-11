import type { Snapshot } from "../../lib/game-types";

// Construct an explicit public projection. A player opening the projector in the
// same browser may have a private `me` receipt; it never reaches this view.
export function publicProjection(snapshot: Snapshot) {
  const settled = snapshot.run?.phase === "reveal" || snapshot.run?.phase === "finished";
  return {
    room_id: snapshot.room_id,
    version: snapshot.version,
    server_time: snapshot.server_time,
    run: snapshot.run,
    round: snapshot.round,
    roster: snapshot.roster.map(({ participant_id, nickname, kind, total_cents, rank }) => ({
      participant_id, nickname, kind, total_cents, rank,
    })),
    reveal: settled ? snapshot.reveal : null,
    final: snapshot.run?.phase === "finished" ? snapshot.final : null,
  };
}

export type PublicSnapshot = ReturnType<typeof publicProjection>;

export function deadline(snapshot: PublicSnapshot): string | null {
  switch (snapshot.run?.phase) {
    case "lobby": return snapshot.run.lobby_deadline_at;
    case "choosing": return snapshot.round?.choosing_deadline_at ?? null;
    case "reveal": return snapshot.round?.reveal_deadline_at ?? null;
    default: return null;
  }
}

export function remainingSeconds(snapshot: PublicSnapshot, serverNow: number) {
  const end = deadline(snapshot);
  return end ? Math.max(0, Math.ceil((Date.parse(end) - serverNow) / 1000)) : null;
}

export function acceptSnapshot(current: PublicSnapshot | null, next: PublicSnapshot) {
  return !current || (next.room_id === current.room_id && next.version >= current.version);
}

export const dollars = (cents: number) => new Intl.NumberFormat("es-SV", {
  style: "currency", currency: "USD", minimumFractionDigits: 2,
}).format(cents / 100);

export function playerJoinUrl(origin: string, roomId: string) {
  const url = new URL("/", origin);
  url.searchParams.set("room", roomId);
  return url.href;
}
