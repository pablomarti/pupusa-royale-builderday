"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getRevealNarration } from "../../lib/game-content";
import { DEFAULT_ROOM_ID } from "../../lib/game-client";
import { dollars, remainingSeconds } from "./model";
import { useProjector } from "./use-projector";
import { JoinCode } from "./JoinCode";
import { Host } from "./Host";
import styles from "./projector.module.css";

export function Projector({ roomId = DEFAULT_ROOM_ID }: { roomId?: string }) {
  const { snapshot, status, clockOffset } = useProjector(roomId);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const phase = snapshot?.run?.phase;
  const remaining = snapshot ? remainingSeconds(snapshot, now + clockOffset) : null;
  const labels = { lobby: "El comal está calentando", choosing: "Elegí en secreto", reveal: "Así quedó la venta", finished: "FIN DE LA PARTIDA" };
  const leaders = snapshot?.final?.champion_ids ?? [];
  const roster = [...(snapshot?.roster ?? [])].sort((a, b) => a.rank - b.rank || a.participant_id.localeCompare(b.participant_id));
  const narration = snapshot?.reveal ? getRevealNarration({
    options: snapshot.reveal.options.map(option => ({ ...option,
      label: snapshot.round?.options.find(item => item.option_id === option.option_id)?.label ?? "Esta opción",
    })),
    results: snapshot.reveal.results,
    isFinal: phase === "finished",
  }) : null;
  const expression = narration?.id === "crowded" ? "skeptical" : narration?.id === "no-choices" ? "sympathetic" : "delighted";
  return <main className={styles.screen}>
    <header className={styles.header}>
      <Link href="/" aria-label="Pupusa Royale, inicio">PUPUSA <span>ROYALE</span></Link>
      <p>Pantalla de la sala · Mirá la venta</p>
    </header>
    <div className={styles.layout}>
      <section className={styles.play} aria-label="Partida en vivo">
        <div className={styles.phaseRow}>
          <p className={styles.eyebrow}>{snapshot?.round ? `Ronda ${snapshot.round.index} de ${snapshot.run?.round_count}${snapshot.round.payout_multiplier === 2 ? " · ganancias ×2" : ""}` : "Va pues, arrimate al comal"}</p>
          {remaining !== null && <div className={styles.clock} role="timer" aria-label={`Tiempo restante: ${remaining} ${remaining === 1 ? "segundo" : "segundos"}`}>{remaining}</div>}
        </div>
        <h1 aria-live="polite">{phase ? labels[phase] : "La sala te espera"}</h1>
        <p className={styles.connection} role="status">{status === "loading" ? "Conectando con la sala…" : status === "reconnecting" ? "Reconectando con la sala… La venta puede haber cambiado." : status === "unavailable" ? "No pudimos abrir la sala. Revisá el enlace y tu conexión; vamos a reintentar." : remaining === 0 ? "Esperando la actualización de la sala…" : ""}</p>
        {phase === "lobby" || !phase ? <div className={styles.welcome}>
          <Host expression="welcoming" />
          <p>Elegí tu jugada en secreto.<br />Leé a tus rivales.<br /><strong>Ganate la corona.</strong></p>
        </div> : <>
          <h2 className={styles.prompt}>{snapshot?.round?.prompt}</h2>
          <p className={styles.help}>{snapshot?.round?.help}</p>
          <div className={styles.options}>{snapshot?.round?.options.map(option => {
            const result = snapshot.reveal?.options.find(item => item.option_id === option.option_id);
            return <article className={styles.option} key={option.option_id}>
              <h3>{option.label}</h3>
              <p>Venta para repartir: {dollars(option.pool_cents)}</p>
              {result ? <><p>{result.count} {result.count === 1 ? "elección" : "elecciones"}</p><strong>{dollars(result.payout_cents)}</strong><p>por elección{snapshot.round?.payout_multiplier === 2 ? " · incluye ×2" : ""}</p></> : <p>Las decisiones siguen en secreto</p>}
            </article>;
          })}</div>
          {narration && <div className={styles.narration}><Host expression={expression} /><p>{narration.text}</p></div>}
          {phase === "finished" && <div className={styles.crown}>
            <strong>{leaders.length ? `♛ ${roster.filter(player => leaders.includes(player.participant_id)).map(player => player.nickname).join(" · ")}` : "Esta vez no hubo corona"}</strong>
            <p>Iniciá otra partida desde tu teléfono.</p>
          </div>}
        </>}
        <section className={styles.ranking} aria-label="Clasificación">
          <h2>{phase === "lobby" ? "Ya están en el comal" : "Así va la caja"}</h2>
          {!roster.length && <p>Cuando alguien entre, aparece aquí.</p>}
          <ol>{roster.map(player => <li key={player.participant_id}>
            <span className={styles.rank}>{player.rank || "—"}</span>
            <span>{player.nickname}{player.kind === "computer" && <small>Computadora</small>}</span>
            <strong>{dollars(player.total_cents)}{snapshot?.reveal && <small>+{dollars(snapshot.reveal.results.find(result => result.participant_id === player.participant_id)?.award_cents ?? 0)} esta ronda</small>}</strong>
          </li>)}</ol>
        </section>
      </section>
      <JoinCode roomId={roomId} />
    </div>
  </main>;
}
