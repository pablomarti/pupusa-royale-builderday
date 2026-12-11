import type { GameClient } from "../../lib/game-client";
import { acceptSnapshot, publicProjection, type PublicSnapshot } from "./model";

type ReadClient = Pick<GameClient, "ensureSession" | "getSnapshot" | "subscribe">;
export type ProjectorState = {
  snapshot: PublicSnapshot | null;
  status: "loading" | "ready" | "reconnecting" | "unavailable";
  clockOffset: number;
};
type Scheduler = {
  now: () => number;
  visible: () => boolean;
  schedule: (callback: () => void, delay: number) => unknown;
  cancel: (timer: unknown) => void;
};

/** Read-only synchronization, isolated from React so races can be exercised. */
export function watchProjector(
  createClient: () => ReadClient,
  roomId: string,
  emit: (state: ProjectorState) => void,
  scheduler: Scheduler = {
    now: Date.now,
    visible: () => !document.hidden,
    schedule: (callback, delay) => setTimeout(callback, delay),
    cancel: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
  },
) {
  let stopped = false;
  let busy = false;
  let pending = false;
  let failures = 0;
  let unsubscribe: (() => void) | undefined;
  let timer: unknown;
  let latest: PublicSnapshot | null = null;
  let offset = 0;
  let client: ReadClient | undefined;
  let channelDown = false;
  let lastStatus: ProjectorState["status"] | undefined;
  const publish = (status: ProjectorState["status"]) => {
    if (stopped) return;
    lastStatus = status;
    emit({ snapshot: latest, status, clockOffset: offset });
  };
  const refresh = async () => {
    if (stopped || !scheduler.visible()) return;
    if (busy) { pending = true; return; }
    busy = true;
    if (timer !== undefined) scheduler.cancel(timer);
    try {
      client ??= createClient();
      await client.ensureSession();
      if (stopped) return;
      if (!unsubscribe) unsubscribe = client.subscribe(roomId, () => { void refresh(); }, status => {
        if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
          channelDown = true;
          publish("reconnecting");
        } else if (status === "SUBSCRIBED" && channelDown) {
          // Notifications may have been missed while the channel was down.
          channelDown = false;
          void refresh();
        }
      });
      const started = scheduler.now();
      const response = await client.getSnapshot(roomId);
      if (stopped) return;
      if (!response.ok || !response.snapshot) throw new Error("snapshot unavailable");
      const next = publicProjection(response.snapshot);
      // Any valid response proves the backend is reachable, even if it is older
      // than the state already shown; never stay stuck in "reconnecting".
      failures = 0;
      if (acceptSnapshot(latest, next)) {
        latest = next;
        offset = Date.parse(next.server_time) - (started + scheduler.now()) / 2;
        publish("ready");
      } else if (lastStatus !== "ready") publish("ready");
    } catch {
      failures += 1;
      publish(latest ? "reconnecting" : "unavailable");
    } finally {
      busy = false;
      const delay = pending && failures === 0 ? 0 : Math.min(30000, 3000 * 2 ** failures);
      pending = false;
      if (!stopped) timer = scheduler.schedule(() => { void refresh(); }, delay);
    }
  };
  void refresh();
  return {
    refresh,
    dispose() {
      stopped = true;
      if (timer !== undefined) scheduler.cancel(timer);
      unsubscribe?.();
    },
  };
}
