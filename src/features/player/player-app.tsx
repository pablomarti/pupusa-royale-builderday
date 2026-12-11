"use client";

/* eslint-disable @next/next/no-img-element -- Approved pixel assets have fixed reserved slots and on-error fallbacks. */
import Link from "next/link";
import { useState, type CSSProperties, type FormEvent } from "react";
import type { Snapshot } from "@/src/lib/game-types";
import { COPY, getRevealNarration, optionExplanation } from "@/src/lib/game-content";
import artManifest from "@/public/art/manifest.json";
import { errorCopy, money } from "./presentation";
import { SoundToggle } from "./sound-toggle";
import { usePlayerGame } from "./use-player-game";
import { FinalBoard } from "./FinalBoard";
import "./player.css";

type ArtEntry = { src: string; width: number; height: number };
const assets: Record<string, ArtEntry | undefined> = artManifest.assets;

function Host({ welcoming = false, expression }: { welcoming?: boolean; expression?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const desired = assets[`host.${expression ?? (welcoming ? "welcoming" : "neutral")}`];
  const neutral = assets["host.neutral"];
  const asset = desired && !failed.includes(desired.src) ? desired : neutral && !failed.includes(neutral.src) ? neutral : undefined;
  return <div className="pr-host" aria-hidden="true">{asset ? <img src={asset.src} width={asset.width} height={asset.height} alt="" onError={() => setFailed((values) => [...values, asset.src])} /> : <span className="pr-host-fallback">♛</span>}</div>;
}

function Brand() {
  const [failed, setFailed] = useState(false);
  const logo = assets["brand.wordmark"];
  return <Link className="pr-brand" href="/" aria-label="Pupusa Royale, inicio">{logo && !failed ? <img className="pr-wordmark" src={logo.src} width="192" height="40" alt="Pupusa Royale" onError={() => setFailed(true)} /> : <span>PUPUSA<br /><b>ROYALE</b></span>}</Link>;
}

function Ranking({ snapshot, full = false }: { snapshot: Snapshot; full?: boolean }) {
  const rows = snapshot.roster;
  const own = snapshot.me.participant_id;
  const visible = full ? rows : rows.filter((row, i) => i < 3 || row.participant_id === own);
  return <ol className="pr-ranking" aria-label="Clasificación por ventas">{visible.map((row, i) => <li key={row.participant_id} className={row.participant_id === own ? "pr-is-me" : ""}>
    {i === 3 && rows.indexOf(row) > 3 && <span className="pr-ranking-gap" aria-hidden="true">···</span>}
    <span className="pr-rank"><span aria-hidden="true">{row.rank.toString().padStart(2, "0")}</span><span className="pr-sr-only">Puesto {row.rank}: </span></span>
    <span className="pr-name">{row.nickname}{rows.filter((entry) => entry.nickname === row.nickname).length > 1 && <span className="pr-name-discriminator"> · {row.participant_id.slice(-4)}</span>}{row.participant_id === own && <>{" "}<small>Vos</small></>}{row.kind === "computer" && <>{" "}<small>Computadora</small></>}</span>
    <strong>{money(row.total_cents)}</strong>
  </li>)}</ol>;
}

function Countdown({ seconds, label }: { seconds: number | null; label: string }) {
  return <div className={`pr-clock ${seconds !== null && seconds <= 3 ? "pr-urgent" : ""}`} role="timer" aria-label={`${label}: ${seconds === null ? "sincronizando" : `${seconds} segundos`}`}><span>{label}</span><strong aria-hidden="true">{seconds === null ? "—" : seconds.toString().padStart(2, "0")}<small>s</small></strong></div>;
}

export function PlayerApp() {
  const game = usePlayerGame();
  const [name, setName] = useState("");
  const [showRanking, setShowRanking] = useState(false);
  const snapshot = game.snapshot;
  const run = snapshot?.run;
  const round = snapshot?.round;
  const phase = run?.phase;
  const joined = snapshot && snapshot.me.role !== "visitor";
  const spectator = snapshot?.me.role === "spectator";
  const me = snapshot && joined && snapshot.me.participant_id ? snapshot.roster.find((row) => row.participant_id === snapshot.me.participant_id) : undefined;
  // Only pair a reveal with the round it belongs to, so bars never mix another round's counts with these labels.
  const reveal = snapshot?.reveal && round && snapshot.reveal.round_id === round.id ? snapshot.reveal : null;
  const myResult = snapshot && reveal?.results.find((row) => row.participant_id === snapshot.me.participant_id);
  const computers = snapshot?.roster.filter((row) => row.kind === "computer").length ?? 0;
  const chosen = snapshot?.me.choice?.round_id === round?.id ? snapshot?.me.choice?.option_id : null;
  const distributions = reveal && round ? reveal.options.map((option) => ({ ...option, label: round.options.find((row) => row.option_id === option.option_id)?.label ?? option.option_id })) : [];
  const narration = reveal ? getRevealNarration({ options: distributions, results: reveal.results, isFinal: round?.index === run?.round_count }) : null;
  const acceptedCount = distributions.reduce((sum, option) => sum + option.count, 0);
  const noChoice = reveal?.results.filter((row) => row.choice_option_id === null).length ?? 0;
  // Unjoined visitors are on the welcome form: do not narrate a run they are not part of.
  const status = !joined ? "" : phase === "lobby" ? "Tu pupusería está lista. La partida arranca pronto." : phase === "choosing" ? spectator ? "La partida ya empezó. Mirá esta y jugá la próxima." : chosen ? COPY.choiceAccepted : game.pending === "choice" ? "Enviando tu elección…" : game.uncertain ? "Tu envío no se confirmó todavía." : game.seconds === 0 ? "Cerrando ronda…" : game.seconds !== null && game.seconds <= 3 ? "¡Puchica, quedan pocos segundos! Elegí ya." : "Elegí antes de que cierre la ronda." : phase === "reveal" ? narration?.text ?? "Destapando la venta…" : phase === "finished" ? "Terminó la partida. ¿Otra vuelta al comal?" : "";

  const submitName = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void game.join(name || game.nickname); };

  return <main className="pr-shell">
    <header className="pr-masthead"><Brand /><span className="pr-room-tag">Hecho de masa.<br /><b>Jugado con cabeza.</b></span><SoundToggle /></header>
    <div className="pr-live-status" role="status" aria-live="polite">{game.loading ? "Calentando el comal…" : !game.connected ? "Sin conexión. Tu elección solo cuenta si fue recibida." : status}</div>
    {game.error && <div className="pr-error" role="alert"><span>{game.error}</span><button type="button" onClick={() => void game.reconnect()}>Reconectar</button></div>}
    {!game.loading && !game.configured && <section className="pr-notice"><h2>El comal está calentando</h2><p>La sala todavía no está disponible. Volvé en un ratito para abrir tu pupusería.</p></section>}

    {(!joined || !run) && <section className="pr-welcome" aria-labelledby="pr-welcome-title">
      <div className="pr-welcome-copy"><p className="pr-eyebrow">Un comal. Muchas jugadas.</p><h1 id="pr-welcome-title">La corona<br />se gana<br /><em>vendiendo.</em></h1><p className="pr-lead">Elegí cuánto cobrás por pupusa. Si otros cobran lo mismo, se reparten los clientes. <strong>Hay 12 clientes. Si 3 puestos venden a $1, cada puesto atiende a 4.</strong></p>
        <form onSubmit={submitName} className="pr-join"><label htmlFor="pr-nickname">¿Cómo se llama tu pupusería?</label><input id="pr-nickname" name="nickname" value={name || game.nickname} onChange={(event) => { setName(event.target.value); game.setNicknameDraft(event.target.value); }} autoComplete="off" placeholder="Ej. El Comal Alegre" readOnly={!!game.pending} aria-describedby="pr-identity-note" aria-invalid={game.error === errorCopy("INVALID_NICKNAME") || undefined} required />
          <button className="pr-primary" disabled={game.loading || !game.configured || !!game.pending || !game.connected} type="submit">{game.pending === "join" ? "Abriendo tu pupusería…" : "Abrir mi pupusería"}<span aria-hidden="true">↗</span></button><p id="pr-identity-note" className="pr-fine">Sin correo ni contraseña. Tu pupusería se guarda en este navegador.</p>
        </form>
      </div>
      <aside className="pr-welcome-art"><span className="pr-sticker">Desde el comal<br />hasta la corona</span><Host welcoming /><p>“Va pues,<br />¡encendé el comal!”</p><span className="pr-host-credit">LA JEFA · Tu narradora</span></aside>
      <ol className="pr-instructions"><li><span>01</span><h2>Elegí en 3 segundos</h2><p>Elegí en secreto. Un toque es final: no podés cambiar.</p></li><li><span>02</span><h2>Fijate en los demás</h2><p>Si cobrás igual que otros, se reparten los clientes. Menos puestos, más clientes para vos.</p></li><li><span>03</span><h2>Buscá la corona</h2><p>Son 3 rondas. El resultado y la siguiente ronda salen solos. La última paga ×2.</p></li></ol>
    </section>}

    {joined && run && snapshot && <section className="pr-game" aria-label="Tu partida">
      <div className="pr-game-top"><div><p className="pr-eyebrow">{spectator ? "Desde la barra" : me?.nickname ?? "Tu pupusería"}</p><strong>{spectator ? "MODO ESPECTADOR" : money(me?.total_cents ?? 0)}</strong></div><span className="pr-round-chip">{phase === "lobby" ? "PREPARATE" : phase === "finished" ? "FIN DE LA PARTIDA" : `RONDA ${round?.index ?? 1} DE ${run.round_count}`}</span></div>
      {spectator && phase !== "finished" && <p className="pr-spectator-note">La partida ya empezó. Mirá esta y jugá la próxima.</p>}
      {phase === "lobby" && <div className="pr-lobby"><Host welcoming /><p className="pr-eyebrow">Tu pupusería está lista</p><h1>¡Encendé<br />el comal!</h1><p>Las decisiones son secretas hasta el cierre.</p><p>{snapshot.roster.filter((row) => row.kind === "human").length} pupusería(s) en la sala</p><p className="pr-fine">Hasta completar 3 puestos, se suman computadoras. No son personas conectadas.</p><Countdown seconds={game.seconds} label="La partida empieza en" /></div>}
      {phase === "choosing" && round && <>
        <div className="pr-round-heading"><p className="pr-eyebrow">{round.type === "precio" ? "Poné precio" : round.type === "lugar" ? "Buscá tu puesto" : "Prepará la venta"}</p><Countdown seconds={game.seconds} label="Cierra en" /></div>
        {round.payout_multiplier === 2 && <p className="pr-double">Última ronda · ganancias ×2</p>}
        <h1 className="pr-question">{round.prompt}</h1><p className="pr-help">{round.help}</p>
        {!spectator && <div className="pr-options" role="group" aria-label="Elegí tu jugada">{round.options.map((option, index) => <button type="button" key={option.option_id} className={`pr-option ${chosen === option.option_id ? "pr-selected" : ""}`} disabled={!game.connected || !!game.pending || !!chosen || game.seconds === null || game.seconds === 0 || (!!game.uncertain && game.uncertain.optionId !== option.option_id)} onClick={() => void game.choose(option.option_id)} aria-pressed={chosen === option.option_id}><span className="pr-option-number" aria-hidden="true">{chosen === option.option_id ? "✓" : (index + 1).toString().padStart(2, "0")}</span><span><strong>{option.label}{round.type === "precio" && !/por pupusa/i.test(option.label) ? " por pupusa" : ""}</strong></span><span aria-hidden="true">↗</span></button>)}</div>}
        {!spectator && <p className="pr-choice-note">{chosen ? `Elegiste: ${round.options.find((option) => option.option_id === chosen)?.label}. Se revela al cerrar.` : game.uncertain ? "El envío no se confirmó. Cuando vuelva la conexión, tocá la misma opción para reintentarlo." : "Un toque confirma. No podés cambiar después."}</p>}
        {computers > 0 && <p className="pr-fine">Jugás con {computers} computadora{computers === 1 ? "" : "s"}.</p>}
      </>}
      {phase === "reveal" && round && <div className="pr-round-heading"><p className="pr-eyebrow">Se destapó la venta</p><Countdown seconds={game.seconds} label={round.index === run.round_count ? "Resultados en" : "Próxima ronda en"} /></div>}
      {phase === "reveal" && (!reveal || !round) && <p className="pr-help">Destapando la venta…</p>}
      {phase === "finished" && <FinalBoard snapshot={snapshot} busy={!!game.pending} replaying={game.pending === "replay"} connected={game.connected} onReplay={() => void game.replay()} />}
      {(phase === "reveal" || phase === "finished") && reveal && round && <>
        {phase === "reveal" && !spectator && myResult && <div className="pr-payout"><span>{myResult.choice_option_id ? "Tu venta de esta ronda" : "Esta ronda te quedaste sin elegir"}</span><strong>+{money(myResult.award_cents)}</strong><small>Total: {money(myResult.total_after_cents)}{round.payout_multiplier === 2 ? ` · ${money(myResult.base_award_cents)} × 2` : ""}</small></div>}
        <section className="pr-distribution" aria-label="Así eligió la sala"><h2>{phase === "finished" ? "La última venta" : "Así eligió la sala"}</h2>{distributions.map((option) => <div className="pr-distribution-row" key={option.option_id}><div><strong>{option.label}</strong><span>{option.count} {option.count === 1 ? "puesto" : "puestos"} · {acceptedCount ? Math.round(option.count / acceptedCount * 100) : 0}%{myResult?.choice_option_id === option.option_id ? " · Vos" : ""}</span></div><div className="pr-bar-track"><div className="pr-bar" style={{ "--pr-bar-width": `${acceptedCount ? option.count / acceptedCount * 100 : 0}%` } as CSSProperties} /></div><p>{optionExplanation(option)}</p></div>)}{noChoice > 0 && <p className="pr-fine">{noChoice} puesto(s) sin elección. Ganaron $0.00 y siguen en la partida.</p>}{acceptedCount === 0 && <p>Nadie eligió esta ronda.</p>}</section>
        <div className="pr-narrator"><Host expression={narration?.id === "crowded" ? "skeptical" : narration?.id === "no-choices" ? "sympathetic" : "delighted"} /><p>{narration?.text ?? "¡Se destapó la venta!"}</p></div>
      </>}
      {phase === "reveal" && <section className="pr-ranking-section"><div className="pr-section-title"><h2>La venta manda</h2>{<button className="pr-text-button" type="button" aria-expanded={showRanking} onClick={() => setShowRanking((value) => !value)}>{showRanking ? "Ver menos" : "Ver clasificación"}</button>}</div><Ranking snapshot={snapshot} full={showRanking} /></section>}
    </section>}
    <footer className="pr-footer"><span>PUPUSA ROYALE · Elegí con cabeza.</span><Link href={`/projector?room=${game.roomId}`}>Ver la pantalla de la sala ↗</Link></footer>
  </main>;
}
