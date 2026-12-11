"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createGameAudio, type AudioStatus, type GameAudio, type MusicState } from "@/src/lib/audio";

type AudioView = { status: AudioStatus; music: MusicState };

const POLL_MS = 750;

function read(audio: GameAudio): AudioView {
  const { status, music } = audio.getDiagnostics();
  return { status, music };
}

/** Music on/off for the player page. Presentation only: never touches game state. */
export function SoundToggle() {
  const audioRef = useRef<GameAudio | null>(null);
  const [view, setView] = useState<AudioView | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(false);

  const sync = useCallback((audio: GameAudio) => {
    if (audioRef.current !== audio) return; // disposed or replaced: no post-unmount updates
    const next = read(audio);
    setView((prev) => (prev && prev.status === next.status && prev.music === next.music ? prev : next));
  }, []);

  useEffect(() => {
    const audio = createGameAudio();
    audioRef.current = audio;
    const unsubscribe = audio.subscribe(() => sync(audio));
    sync(audio);
    return () => {
      audioRef.current = null;
      unsubscribe();
      audio.dispose();
    };
  }, [sync]);

  // Diagnostics such as a blocked resume do not always notify subscribers: poll while sound is on,
  // and ask for the loop again when the tab comes back (the controller pauses it on hide).
  useEffect(() => {
    const audio = audioRef.current;
    if (!enabled || !audio) return;
    const timer = window.setInterval(() => sync(audio), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible" || audioRef.current !== audio) return;
      audio.setMusicPlaying(true);
      sync(audio);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, sync]);

  const turnOn = () => {
    const audio = audioRef.current;
    if (!audio) return;
    // activate() must run synchronously inside the trusted click; it also clears the muted preference.
    const activation = audio.activate();
    audio.setMusicPlaying(true);
    setEnabled(true);
    setPending(true);
    sync(audio);
    const settle = () => {
      if (audioRef.current !== audio) return;
      setPending(false);
      sync(audio);
    };
    activation.then(settle, settle);
  };

  const turnOff = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.setMusicPlaying(false);
    audio.setMuted(true);
    setEnabled(false);
    setPending(false);
    sync(audio);
  };

  if (view?.status === "unavailable" || view?.music === "failed") {
    return <span className="pr-sound pr-fine" role="status">Sonido no disponible</span>;
  }

  const blocked = enabled && !pending && view?.status === "locked";
  const on = enabled && !blocked && view?.status !== "muted";

  return <span className="pr-sound">
    <button className="pr-text-button" type="button" disabled={!view} aria-pressed={on} onClick={on ? turnOff : turnOn}>
      {on ? "Silenciar" : "Activar sonido"}
    </button>
    {blocked && <small className="pr-fine" role="status"> Puchica, no sonó. Tocá otra vez.</small>}
  </span>;
}
