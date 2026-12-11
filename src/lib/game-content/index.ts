/** Authored content and pure reference only. SQL owns acceptance and settlement. */
export const RULES_VERSION = "sales-pool-v1";
export const MANIFEST_ID = "tres-precios-v1";
export const MAX_PARTICIPANTS = 50;
export type RoundType = "precio" | "lugar" | "evento";
export type PayoutMultiplier = 1 | 2;
export type ScenarioOption = Readonly<{
  option_id: string;
  label: string;
  price_cents: number | null;
  demand_units_per_participant: number | null;
  pool_cents_per_participant: number;
}>;
export type Scenario = Readonly<{
  scenario_id: string;
  rules_version: typeof RULES_VERSION;
  type: RoundType;
  prompt: string;
  help: string;
  options: readonly ScenarioOption[];
}>;
const price = (cents: number, demand: number): ScenarioOption => Object.freeze({
  option_id: `precio-${cents}`, label: formatCents(cents), price_cents: cents,
  demand_units_per_participant: demand, pool_cents_per_participant: cents * demand,
});
const place = (option_id: string, label: string, pool: number): ScenarioOption => Object.freeze({
  option_id, label, price_cents: null, demand_units_per_participant: null,
  pool_cents_per_participant: pool,
});
const scenario = (definition: Omit<Scenario, "rules_version">): Scenario => Object.freeze({
  ...definition, rules_version: RULES_VERSION, options: Object.freeze([...definition.options]),
});
export const SCENARIOS: readonly Scenario[] = Object.freeze([
  scenario({ scenario_id: "precio-apertura-v1", type: "precio",
    prompt: "Elegí cuánto cobrás por pupusa. Si otros cobran lo mismo, se reparten los clientes.",
    help: "Elegí en secreto. Mientras menos puestos cobren lo mismo que vos, más vendés.",
    options: [price(100, 6), price(150, 4), price(200, 3)] }),
  scenario({ scenario_id: "precio-mercado-v1", type: "precio",
    prompt: "Elegí cuánto cobrás por pupusa. Si otros cobran lo mismo, se reparten los clientes.",
    help: "Barato llama más clientes; caro deja más por pupusa. Si muchos cobran igual, a cada puesto le toca menos.",
    options: [price(100, 6), price(150, 4), price(250, 2)] }),
  scenario({ scenario_id: "lugar-salida-v1", type: "lugar",
    prompt: "¿Dónde abrís el puesto? La venta del lugar se reparte entre quienes lleguen.",
    help: "Elegí un lugar. La venta se comparte solo entre los puestos que elijan ese lugar.",
    options: [place("lugar-parque", "Parque", 600), place("lugar-mercado", "Mercado", 750), place("lugar-terminal", "Terminal", 450)] }),
  scenario({ scenario_id: "evento-fiesta-v1", type: "evento",
    prompt: "Hay fiesta en la colonia. ¿Qué preparás? La venta de cada especialidad se reparte.",
    help: "Elegí tu especialidad. Mirá la venta y pensá cuántos puestos la van a compartir.",
    options: [place("evento-queso", "Queso", 600), place("evento-revueltas", "Revueltas", 750), place("evento-frijol", "Frijol con queso", 450)] }),
]);
export const RUN_MANIFEST = Object.freeze({
  manifest_id: MANIFEST_ID, rules_version: RULES_VERSION,
  rounds: Object.freeze(([
    { scenario_id: "precio-apertura-v1", payout_multiplier: 1 },
    { scenario_id: "precio-mercado-v1", payout_multiplier: 1 },
    { scenario_id: "precio-mercado-v1", payout_multiplier: 2 },
  ] satisfies Array<{ scenario_id: string; payout_multiplier: PayoutMultiplier }>).map(round => Object.freeze(round))),
});
export function getScenario(id: string): Scenario | undefined {
  return SCENARIOS.find(item => item.scenario_id === id);
}
function integer(value: number, name: string, maximum = Number.MAX_SAFE_INTEGER): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw new RangeError(`${name} must be a bounded nonnegative safe integer`);
  }
}
export function formatCents(cents: number): string {
  integer(cents, "cents");
  return `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
export type PublicOption = Readonly<{
  option_id: string; label: string; pool_cents: number;
  price_cents: number | null; demand_units_per_participant: number | null;
}>;
/** Reference/catalog expansion; consumers must display the server's frozen pool. */
export function buildRoundOptions(definition: Scenario, participantCount: number): PublicOption[] {
  integer(participantCount, "participant_count", MAX_PARTICIPANTS);
  if (participantCount === 0) throw new RangeError("A round needs a participant");
  const ids = new Set<string>();
  if (definition.rules_version !== RULES_VERSION || definition.options.length < 2 || definition.options.length > 6) {
    throw new RangeError("Invalid scenario catalog");
  }
  return definition.options.map(option => {
    if (!option.option_id || ids.has(option.option_id)) throw new RangeError("Duplicate or empty option ID");
    ids.add(option.option_id);
    integer(option.pool_cents_per_participant, "pool_cents_per_participant");
    const pool_cents = option.pool_cents_per_participant * participantCount;
    integer(pool_cents, "pool_cents", 1_000_000);
    if (definition.type === "precio") {
      if (option.price_cents === null || option.demand_units_per_participant === null) throw new RangeError("Missing price inputs");
      integer(option.price_cents, "price_cents");
      integer(option.demand_units_per_participant, "demand_units_per_participant");
      if (option.price_cents * option.demand_units_per_participant !== option.pool_cents_per_participant) {
        throw new RangeError("Price inputs disagree with pool");
      }
    }
    return { option_id: option.option_id, label: option.label, pool_cents,
      price_cents: option.price_cents, demand_units_per_participant: option.demand_units_per_participant };
  });
}
export type ReferenceParticipant = Readonly<{
  participant_id: string; choice_option_id: string | null; total_cents: number;
}>;
export type OptionSettlement = {
  option_id: string; count: number; pool_cents: number; base_payout_cents: number;
  payout_cents: number; discarded_remainder_cents: number; unclaimed_pool_cents: number;
};
export type ReferenceResult = {
  participant_id: string; choice_option_id: string | null; base_award_cents: number;
  award_cents: number; total_after_cents: number; round_rank: number; run_rank_after: number;
};
/** Competition ranks: equal money always means equal rank; row order breaks no tie. */
export function competitionRanks(values: readonly number[]): number[] {
  values.forEach(value => integer(value, "rank value"));
  const sorted = [...values].sort((a, b) => b - a);
  const ranks = new Map<number, number>();
  sorted.forEach((value, index) => { if (!ranks.has(value)) ranks.set(value, index + 1); });
  return values.map(value => ranks.get(value)!);
}
/** No mutation, randomness, clock, network or bot advantage. Never writes a score. */
export function settleRound(definition: Scenario, participants: readonly ReferenceParticipant[], multiplier: PayoutMultiplier = 1): {
  options: OptionSettlement[]; results: ReferenceResult[]; winner_ids: string[];
} {
  if (multiplier !== 1 && multiplier !== 2) throw new RangeError("Invalid payout multiplier");
  const publicOptions = buildRoundOptions(definition, participants.length);
  const validOptions = new Set(publicOptions.map(option => option.option_id));
  const participantIds = new Set<string>();
  const counts = new Map<string, number>();
  for (const participant of participants) {
    if (!participant.participant_id || participantIds.has(participant.participant_id)) throw new RangeError("Duplicate or empty participant ID");
    participantIds.add(participant.participant_id);
    integer(participant.total_cents, "total_cents", 20_000_000);
    if (participant.choice_option_id !== null) {
      if (!validOptions.has(participant.choice_option_id)) throw new RangeError("Invalid option ID");
      counts.set(participant.choice_option_id, (counts.get(participant.choice_option_id) ?? 0) + 1);
    }
  }
  const options = publicOptions.map(option => {
    const count = counts.get(option.option_id) ?? 0;
    const base = count === 0 ? 0 : Math.floor(option.pool_cents / count);
    return { option_id: option.option_id, count, pool_cents: option.pool_cents,
      base_payout_cents: base, payout_cents: base * multiplier,
      discarded_remainder_cents: count === 0 ? 0 : option.pool_cents - count * base,
      unclaimed_pool_cents: count === 0 ? option.pool_cents : 0 };
  });
  const payouts = new Map(options.map(option => [option.option_id, option]));
  const partial = participants.map(participant => {
    const payout = participant.choice_option_id === null ? undefined : payouts.get(participant.choice_option_id);
    const award = payout?.payout_cents ?? 0;
    const total = participant.total_cents + award;
    integer(total, "total_after_cents", 20_000_000);
    return { participant_id: participant.participant_id, choice_option_id: participant.choice_option_id,
      base_award_cents: payout?.base_payout_cents ?? 0, award_cents: award, total_after_cents: total };
  });
  const roundRanks = competitionRanks(partial.map(result => result.award_cents));
  const runRanks = competitionRanks(partial.map(result => result.total_after_cents));
  const results = partial.map((result, index) => ({ ...result, round_rank: roundRanks[index], run_rank_after: runRanks[index] }));
  return { options, results, winner_ids: results.filter(result => result.award_cents > 0 && result.round_rank === 1).map(result => result.participant_id) };
}
export const COPY = Object.freeze({
  opener: "¡Encendé el comal! Poné tu precio en secreto: si otros cobran igual, se reparten los clientes.",
  choiceAccepted: "¡Cabal! Tu elección queda guardada.",
  choosingReminder: "Elegí antes de que cierre la ronda.",
  revealGeneric: "¡Se destapó la venta!",
  noChoice: "Esta ronda te quedaste sin elegir. Ganaste $0.00; seguís en la partida.",
  finalOpens: "¡Va pues, última vuelta al comal! Esta ronda paga el doble.",
  finished: "FIN DE LA PARTIDA",
  record: "RÉCORD",
  newBest: "¡Qué chivo! Nueva mejor venta.",
  equalBest: "Igualaste tu mejor venta.",
  noChampion: "El comal quedó esperando. ¿Probamos otra partida?",
  computerSuffix: "computadora",
});
export function computerLabel(name: string): string {
  return `${name} · ${COPY.computerSuffix}`;
}
export function computerNotice(count: number): string {
  integer(count, "computer count", 2);
  return count === 0 ? "Jugás con otros puestos." : `Jugás con ${count} ${count === 1 ? "computadora" : "computadoras"}.`;
}
export function roundHeading(index: number, count: number, multiplier: PayoutMultiplier): string {
  integer(index, "round index", 10); integer(count, "round count", 10);
  if (index < 1 || index > count || (multiplier !== 1 && multiplier !== 2)) throw new RangeError("Invalid round heading");
  return `Ronda ${index} de ${count}${multiplier === 2 ? " · ganancias ×2" : ""}`;
}
export function getResultTitle(input: {
  accepted_choice_count: number; total_cents: number; rank: number; champion_count: number;
}): string {
  integer(input.accepted_choice_count, "accepted_choice_count", 10);
  integer(input.total_cents, "total_cents", 20_000_000);
  integer(input.rank, "rank", MAX_PARTICIPANTS);
  integer(input.champion_count, "champion_count", MAX_PARTICIPANTS);
  if (input.accepted_choice_count === 0) return "El comal te espera";
  if (input.total_cents > 0 && input.rank === 1) return input.champion_count > 1 ? "Corona compartida" : "La corona del comal";
  return "Comal con futuro";
}
export type NarrationOption = Pick<OptionSettlement, "option_id" | "count" | "pool_cents" | "base_payout_cents" | "payout_cents"> & { label: string };
/** Supply already-authoritative reveal data. This selects copy, never awards. */
export function getRevealNarration(input: {
  options: readonly NarrationOption[]; results: readonly { award_cents: number }[]; isFinal?: boolean;
}): { id: "no-choices" | "tie" | "crowded" | "generic"; text: string } {
  if (input.options.every(option => option.count === 0)) return { id: "no-choices", text: input.isFinal
    ? "Nadie eligió esta ronda. Terminó la partida."
    : "Nadie eligió esta ronda. El comal sigue: vamos a la próxima." };
  const largestAward = Math.max(0, ...input.results.map(result => result.award_cents));
  const leaders = input.results.filter(result => result.award_cents === largestAward);
  if (largestAward > 0 && leaders.length > 1) return { id: "tie", text: `¡Empate en la venta! ${leaders.length} puestos ganaron ${formatCents(largestAward)} cada uno.` };
  const most = Math.max(...input.options.map(option => option.count));
  const crowded = input.options.filter(option => option.count === most);
  if (most >= 2 && crowded.length === 1) return { id: "crowded", text: `¡Puchica, ${most} puestos se fueron por ${crowded[0].label}! Les tocó repartirse.` };
  return { id: "generic", text: COPY.revealGeneric };
}
export function optionExplanation(option: NarrationOption): string {
  if (option.count === 0) return `${option.label}: nadie lo eligió.`;
  return option.count === 1
    ? `${option.label}: 1 puesto lo eligió y vendió ${formatCents(option.base_payout_cents)}.`
    : `${option.label}: ${option.count} puestos lo eligieron. Cada uno vendió ${formatCents(option.base_payout_cents)}.`;
}
export function finalAwardExplanation(base: number, award: number): string {
  return `Tu venta: ${formatCents(base)} × 2 = ${formatCents(award)}.`;
}
