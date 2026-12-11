export type Phase = 'lobby' | 'choosing' | 'reveal' | 'finished';
export type GameOption = { option_id: string; label: string; pool_cents: number; price_cents: number | null; demand_units_per_participant: number | null };
export type Snapshot = {
  contract_version: 1; room_id: string; version: number; server_time: string; current_run_id: string | null;
  run: null | { id: string; phase: Phase; rules_version: string; manifest_id: string; round_count: number; participant_count: number | null; lobby_deadline_at: string | null; finished_at: string | null };
  round: null | { id: string; index: number; scenario_id: string; type: 'precio' | 'lugar' | 'evento'; prompt: string; help: string; payout_multiplier: number; choosing_deadline_at: string; reveal_deadline_at: string | null; options: GameOption[] };
  roster: Array<{ participant_id: string; nickname: string; kind: 'human' | 'computer'; total_cents: number; rank: number }>;
  me: { role: 'visitor' | 'spectator' | 'participant'; participant_id: string | null; choice: null | { round_id: string; option_id: string; accepted_at: string }; record: null | { scope: string; previous_best_cents: number | null; best_cents: number; is_new_best: boolean; equals_best: boolean } };
  reveal: null | { round_id: string; options: Array<{ option_id: string; count: number; pool_cents: number; base_payout_cents: number; payout_cents: number; discarded_remainder_cents: number; unclaimed_pool_cents: number }>; results: Array<{ participant_id: string; choice_option_id: string | null; base_award_cents: number; award_cents: number; total_after_cents: number; round_rank: number; run_rank_after: number }> };
  final: null | { champion_ids: string[]; results: Array<{ participant_id: string; total_cents: number; rank: number; title: string }> };
};
export type RpcEnvelope<T = Record<string, unknown> | null> = { ok: boolean; code: string; server_time: string; data: T | null; snapshot: Snapshot | null };
export type JoinReceipt = { joined?: boolean; created?: boolean; role: 'participant' | 'spectator'; participant_id: string | null };
export type ChoiceReceipt = { accepted: boolean; duplicate: boolean; option_id: string; accepted_at: string };
export type AdvanceReceipt = { advanced: boolean; from: Phase; to: Phase };
