"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createGameClient, DEFAULT_ROOM_ID, isGameConfigured } from "@/src/lib/game-client";
import type { RpcEnvelope, Snapshot } from "@/src/lib/game-types";
import { canAcceptSnapshot, errorCopy, secondsUntil, UNCERTAIN_CHOICE_COPY } from "./presentation";

type Client = ReturnType<typeof createGameClient>;
type Pending = "join" | "choice" | "replay" | null;
type Uncertain = { runId: string; roundId: string; optionId: string };
// pinned: keep the selected run (explicit replay). current: unjoined visitors follow the room's current run.
// follow: a join/replay response deliberately moves this client to the returned run.
type AcceptMode = "pinned" | "current" | "follow";
// failed = transport error, so the server outcome is unknown; rejected = server answered with a domain error.
type ActionResult = "ok" | "rejected" | "failed" | "skipped";

export function usePlayerGame() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [uncertain, setUncertain] = useState<Uncertain | null>(null);
  const [nickname, setNickname] = useState("");
  const [clock, setClock] = useState({ server: 0, local: 0, now: 0 });
  const roomId = useRef(DEFAULT_ROOM_ID);
  const client = useRef<Client | null>(null);
  const current = useRef<Snapshot | null>(null);
  const selectedRun = useRef<string | null>(null);
  const uncertainRef = useRef<Uncertain | null>(null);
  const busy = useRef(false);
  const queued = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const mutation = useRef(false);
  const advanceBusy = useRef(false);
  const retry = useRef({ failures: 0, after: 0 });

  const markUncertain = useCallback((value: Uncertain | null) => {
    uncertainRef.current = value;
    setUncertain(value);
  }, []);

  const accept = useCallback((response: RpcEnvelope<unknown>, started: number, mode: AcceptMode = "pinned") => {
    if (!mounted.current) return;
    const next = response.snapshot;
    const received = performance.now();
    const server = Date.parse(response.server_time);
    if (Number.isFinite(server)) setClock({ server: server + (received - started) / 2, local: received, now: received });
    // Any envelope proves the transport works, even when its snapshot is older than the one on screen.
    setConnected(true);
    if (!next) return;
    const id = next.run?.id ?? null;
    if (mode !== "follow" && !canAcceptSnapshot(mode === "pinned" ? selectedRun.current : null, current.current?.version ?? null, id, next.version)) return;
    if (mode !== "pinned" || !selectedRun.current) selectedRun.current = id;
    current.current = next;
    setSnapshot(next);
    setLoading(false);
    const pendingChoice = uncertainRef.current;
    if (pendingChoice && (id !== pendingChoice.runId || next.round?.id !== pendingChoice.roundId || next.run?.phase !== "choosing" || next.me.choice?.round_id === pendingChoice.roundId)) {
      markUncertain(null);
      setError((message) => message === UNCERTAIN_CHOICE_COPY ? "" : message);
    }
    // Autofill only from this client's own participant row; visitors never inherit a public roster name.
    const me = next.me.role !== "visitor" && next.me.participant_id ? next.roster.find((row) => row.participant_id === next.me.participant_id) : undefined;
    if (me) setNickname(me.nickname);
  }, [markUncertain]);

  const refresh = useCallback(async () => {
    const adapter = client.current;
    if (!adapter || !mounted.current) return;
    if (busy.current) { queued.current = true; return; }
    busy.current = true;
    let requestGeneration = generation.current;
    try {
      do {
        queued.current = false;
        requestGeneration = generation.current;
        // Unjoined visitors are not pinned: they must see (and join) the room's current run, not an old finished one.
        const unpinned = !current.current || current.current.me.role === "visitor";
        const start = performance.now();
        const response = await adapter.getSnapshot(roomId.current, unpinned ? null : selectedRun.current);
        if (!mounted.current) break;
        // A join/replay moved this client meanwhile: drop the stale response but still fetch for the new run.
        if (requestGeneration !== generation.current) { queued.current = true; continue; }
        accept(response, start, unpinned ? "current" : "pinned");
        retry.current = { failures: 0, after: 0 };
        if (response.ok) setError((message) => message === errorCopy() ? "" : message);
        else {
          if (response.code === "RUN_NOT_FOUND") selectedRun.current = null;
          setError(errorCopy(response.code));
        }
      } while (queued.current && mounted.current);
    } catch {
      if (mounted.current && requestGeneration === generation.current) {
        const failures = Math.min(4, retry.current.failures + 1);
        retry.current = { failures, after: performance.now() + 3000 * 2 ** failures };
        setConnected(false); setError((message) => message === UNCERTAIN_CHOICE_COPY ? message : errorCopy());
      }
    } finally {
      busy.current = false;
      if (mounted.current) setLoading(false);
    }
  }, [accept]);

  useEffect(() => {
    mounted.current = true;
    const bootGeneration = ++generation.current;
    const queryRoom = new URLSearchParams(window.location.search).get("room");
    if (queryRoom && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryRoom)) roomId.current = queryRoom;
    let unsubscribe: (() => void) | undefined;
    async function boot() {
      try {
        if (!isGameConfigured()) {
          setConfigured(false); setLoading(false); return;
        }
        const adapter = createGameClient();
        client.current = adapter;
        await adapter.ensureSession();
        if (!mounted.current || bootGeneration !== generation.current) return;
        try { setNickname(localStorage.getItem("pupusa-nickname") ?? ""); } catch { /* Storage is optional. */ }
        unsubscribe = adapter.subscribe(roomId.current, () => { void refresh(); });
        await refresh();
      } catch {
        if (mounted.current && bootGeneration === generation.current) { setError(errorCopy()); setConnected(false); setLoading(false); }
      }
    }
    void boot();
    const online = () => { void refresh(); };
    const offline = () => setConnected(false);
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", online);
    document.addEventListener("visibilitychange", visible);
    const poll = window.setInterval(() => { if (document.visibilityState === "visible" && performance.now() >= retry.current.after) void refresh(); }, 3000);
    const tick = window.setInterval(() => setClock((value) => ({ ...value, now: performance.now() })), 200);
    return () => {
      mounted.current = false;
      generation.current += 1;
      unsubscribe?.();
      window.clearInterval(poll); window.clearInterval(tick);
      window.removeEventListener("online", online); window.removeEventListener("offline", offline);
      window.removeEventListener("focus", online); document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);

  const serverNow = clock.server + clock.now - clock.local;
  const phase = snapshot?.run?.phase;
  const deadline = phase === "lobby" ? snapshot?.run?.lobby_deadline_at : phase === "choosing" ? snapshot?.round?.choosing_deadline_at : phase === "reveal" ? snapshot?.round?.reveal_deadline_at : null;
  const seconds = secondsUntil(deadline, serverNow);
  const lastAdvance = useRef({ key: "", at: 0 });
  useEffect(() => {
    if (!snapshot?.run || !client.current || advanceBusy.current || !connected || seconds !== 0 || snapshot.me.role === "visitor" || phase === "finished") return;
    const key = `${snapshot.run.id}:${phase}:${snapshot.round?.id ?? "lobby"}`;
    const now = performance.now();
    if (lastAdvance.current.key === key && now - lastAdvance.current.at < 2000) return;
    lastAdvance.current = { key, at: now };
    const adapter = client.current;
    advanceBusy.current = true;
    const start = now;
    void adapter.advanceRoom(roomId.current, snapshot.run.id).then((response) => { accept(response, start); void refresh(); }).catch(() => { if (mounted.current) setConnected(false); }).finally(() => { advanceBusy.current = false; });
  }, [snapshot, connected, seconds, phase, clock.now, accept, refresh]);

  const runAction = useCallback(async (kind: Pending, action: (adapter: Client) => Promise<RpcEnvelope<unknown>>, follow: boolean): Promise<ActionResult> => {
    const adapter = client.current;
    if (!adapter || mutation.current) return "skipped";
    mutation.current = true; setPending(kind); setError("");
    const start = performance.now();
    try {
      const response = await action(adapter);
      if (!mounted.current) return "skipped";
      const follows = follow && (response.ok || response.code === "STALE_RUN");
      if (follows) generation.current += 1;
      accept(response, start, follows ? "follow" : "pinned");
      if (follows && !response.snapshot) { selectedRun.current = null; void refresh(); }
      if (!response.ok) { setError(errorCopy(response.code)); return "rejected"; }
      return "ok";
    } catch {
      if (mounted.current) { setError(kind === "choice" ? UNCERTAIN_CHOICE_COPY : errorCopy()); setConnected(false); }
      return "failed";
    } finally {
      mutation.current = false;
      if (mounted.current) setPending(null);
    }
  }, [accept, refresh]);

  const join = useCallback(async (name: string) => {
    const clean = name.trim().replace(/\s+/gu, " ");
    if (!clean || [...clean].length > 20 || /[\p{Cc}]/u.test(name)) { setError(errorCopy("INVALID_NICKNAME")); return; }
    const result = await runAction("join", async (adapter) => {
      const joined = await adapter.joinRoom(roomId.current, clean, current.current?.run?.id);
      const joinedRun = joined.ok ? joined.snapshot?.run : null;
      // Joining a finished run goes straight to its playable successor; an active run is spectated as usual.
      if (joinedRun?.phase === "finished") return adapter.replayRoom(roomId.current, joinedRun.id, clean);
      return joined;
    }, true);
    if (result === "ok") { setNickname(clean); try { localStorage.setItem("pupusa-nickname", clean); } catch { /* Identity uses adapter storage. */ } }
  }, [runAction]);

  const choose = useCallback(async (optionId: string) => {
    const state = current.current;
    if (!client.current || mutation.current || !connected || !state?.run || !state.round || state.run.phase !== "choosing" || state.me.role !== "participant" || state.me.choice?.round_id === state.round.id) return;
    const previous = uncertainRef.current;
    // While an earlier delivery for this round is unknown, only the same option may be retried.
    if (previous && previous.runId === state.run.id && previous.roundId === state.round.id && previous.optionId !== optionId) return;
    const submission = { runId: state.run.id, roundId: state.round.id, optionId };
    markUncertain(submission);
    const result = await runAction("choice", (adapter) => adapter.submitChoice(roomId.current, submission.runId, submission.roundId, optionId), false);
    // Only a transport failure leaves the outcome unknown; any server answer is definitive.
    if (result !== "failed" && uncertainRef.current === submission) markUncertain(null);
    await refresh();
  }, [connected, runAction, refresh, markUncertain]);

  const replay = useCallback(async () => {
    const state = current.current;
    if (!state?.run || state.run.phase !== "finished" || !connected) return;
    await runAction("replay", (adapter) => adapter.replayRoom(roomId.current, state.run!.id, nickname), true);
  }, [nickname, connected, runAction]);

  const reconnect = useCallback(async () => {
    if (!client.current) return;
    try { await client.current.ensureSession(); setError(""); await refresh(); }
    catch { setError(errorCopy()); setConnected(false); }
  }, [refresh]);

  return { snapshot, loading, configured, connected, error, pending, uncertain, nickname, seconds, join, choose, replay, refresh, reconnect, roomId: snapshot?.room_id ?? DEFAULT_ROOM_ID, setNicknameDraft: setNickname };
}
