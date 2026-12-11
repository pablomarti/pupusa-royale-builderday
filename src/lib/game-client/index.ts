'use client';

import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import type { AdvanceReceipt, ChoiceReceipt, JoinReceipt, RpcEnvelope } from '../game-types';

export const DEFAULT_ROOM_ID = process.env.NEXT_PUBLIC_GAME_ROOM_ID || '00000000-0000-4000-8000-000000000001';
export const defaultRoomId = DEFAULT_ROOM_ID;
export function isGameConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
export class GameConnectionError extends Error {
  constructor(public readonly code: string) {
    super('No pudimos conectar con la sala. Probá de nuevo en un ratito.');
    this.name = 'GameConnectionError';
  }
}
export interface GameClient {
  ensureSession(): Promise<void>;
  getSnapshot(roomId: string, runId?: string | null): Promise<RpcEnvelope<null>>;
  joinRoom(roomId: string, nickname: string, expectedRunId?: string | null): Promise<RpcEnvelope<JoinReceipt>>;
  submitChoice(roomId: string, runId: string, roundId: string, optionId: string): Promise<RpcEnvelope<ChoiceReceipt>>;
  advanceRoom(roomId: string, runId: string): Promise<RpcEnvelope<AdvanceReceipt>>;
  replayRoom(roomId: string, finishedRunId: string, nickname: string): Promise<RpcEnvelope<JoinReceipt>>;
  subscribe(roomId: string, onChange: () => void, onStatus?: (status: string) => void): () => void;
}
let singleton: GameClient | null = null;

function buildClient(supabase: SupabaseClient): GameClient {
  let sessionRequest: Promise<void> | null = null;
  const ensureSession = (): Promise<void> => {
    if (!sessionRequest) {
      const restore = async () => {
        const { data, error } = await supabase.auth.getSession();
        if (error && (data.session || isAuthRetryableFetchError(error))) throw new GameConnectionError('AUTH_SESSION');
        if (!data.session) {
          const signedIn = await supabase.auth.signInAnonymously();
          if (signedIn.error || !signedIn.data.session) throw new GameConnectionError('AUTH_SIGN_IN');
        }
      };
      // Serialize initial sign-in across tabs without nesting the SDK's own lock.
      sessionRequest = (typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request('pupusa-anonymous-init', restore).then(() => undefined)
        : restore()).finally(() => { sessionRequest = null; });
    }
    return sessionRequest;
  };
  async function rpc<T>(name: string, args: Record<string, string | null>): Promise<RpcEnvelope<T>> {
    await ensureSession();
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw new GameConnectionError(error.code || 'RPC_UNAVAILABLE');
    if (!data || typeof data.ok !== 'boolean' || typeof data.code !== 'string' ||
        (data.snapshot && data.snapshot.contract_version !== 1)) {
      throw new GameConnectionError('INVALID_RESPONSE');
    }
    return data as RpcEnvelope<T>;
  }
  return {
    ensureSession,
    getSnapshot: (roomId, runId = null) => rpc('get_snapshot', { p_room_id: roomId, p_run_id: runId }),
    joinRoom: (roomId, nickname, expectedRunId = null) => rpc('join_room', { p_room_id: roomId, p_nickname: nickname, p_expected_run_id: expectedRunId }),
    submitChoice: (roomId, runId, roundId, optionId) => rpc('submit_choice', { p_room_id: roomId, p_run_id: runId, p_round_id: roundId, p_option_id: optionId }),
    advanceRoom: (roomId, runId) => rpc('advance_room', { p_room_id: roomId, p_run_id: runId }),
    replayRoom: (roomId, finishedRunId, nickname) => rpc('replay_room', { p_room_id: roomId, p_finished_run_id: finishedRunId, p_nickname: nickname }),
    subscribe(roomId, onChange, onStatus) {
      let active = true;
      let channel: ReturnType<SupabaseClient['channel']> | null = null;
      const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
        // Auth callbacks run under the SDK lock: refresh outside that callback.
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED') {
          setTimeout(() => { if (active) onChange(); }, 0);
        }
      });
      void ensureSession().then(() => {
        if (!active) return;
        channel = supabase.channel(`room:${roomId}:${Math.random().toString(36).slice(2)}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'room_signals', filter: `room_id=eq.${roomId}` }, () => { if (active) onChange(); })
          .subscribe((status) => {
            if (!active) return;
            onStatus?.(status);
            if (status === 'SUBSCRIBED') onChange();
          });
      }).catch(() => { if (active) onStatus?.('CHANNEL_ERROR'); });
      return () => {
        active = false;
        authListener.subscription.unsubscribe();
        if (channel) void supabase.removeChannel(channel);
      };
    },
  };
}

export function createGameClient(): GameClient {
  if (!singleton) {
    if (!isGameConfigured()) throw new GameConnectionError('NOT_CONFIGURED');
    singleton = buildClient(createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } },
    ));
  }
  return singleton;
}
export function getGameClient(): GameClient | null { return isGameConfigured() ? createGameClient() : null; }
