export function money(cents: number) {
  return new Intl.NumberFormat("es-SV", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function secondsUntil(deadline: string | null | undefined, serverTime: number) {
  if (!deadline || !Number.isFinite(serverTime)) return null;
  const end = Date.parse(deadline);
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - serverTime) / 1000)) : null;
}

const messages: Record<string, string> = {
  INVALID_NICKNAME: "Poné un nombre de 1 a 20 caracteres, sin saltos de línea.",
  ROOM_FULL: "La sala está llena. Probá entrar de nuevo en un ratito.",
  ROOM_NOT_FOUND: "No encontramos esta sala. Volvé a intentar.",
  RUN_NOT_FOUND: "No encontramos esta partida. Reconectá para actualizarla.",
  STALE_RUN: "La sala cambió de partida. Actualizá y volvé a entrar.",
  ROUND_NOT_CURRENT: "La ronda ya cambió. Estamos actualizando el comal.",
  NOT_JOINED: "Entrá con el nombre de tu pupusería para jugar.",
  NOT_PARTICIPANT: "Esta partida ya empezó. Mirá esta y jugá la próxima.",
  NOT_CHOOSING: "La ronda ya cerró. Mirá cómo quedó la venta.",
  DEADLINE_PASSED: "La ronda cerró antes de recibir tu elección.",
  INVALID_OPTION: "Esa opción ya no está disponible. Actualizá la ronda.",
  ALREADY_SUBMITTED: "Tu primera elección ya quedó guardada.",
  RUN_NOT_FINISHED: "Esta partida sigue en juego. Esperá el resultado final.",
};

/** Transport failure during submit: the server may or may not have stored the choice. */
export const UNCERTAIN_CHOICE_COPY = "No se confirmó tu envío. Cuando vuelva la conexión, tocá la misma opción para reintentarlo.";

export function errorCopy(code?: string) {
  return (code && messages[code]) || "No pudimos conectar con el comal. Volvé a intentar.";
}

export function canAcceptSnapshot(selectedRun: string | null, version: number | null, incomingRun: string | null, incomingVersion: number) {
  return !(selectedRun && incomingRun !== selectedRun) && (version === null || incomingVersion >= version);
}
