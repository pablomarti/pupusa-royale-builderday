"use client";

import { useEffect, useState } from "react";
import { createGameClient } from "../../lib/game-client";
import { watchProjector, type ProjectorState } from "./watcher";

export function useProjector(roomId: string) {
  const [state, setState] = useState<ProjectorState>({ snapshot: null, status: "loading", clockOffset: 0 });
  useEffect(() => {
    const watcher = watchProjector(createGameClient, roomId, setState);
    const resume = () => { if (!document.hidden) void watcher.refresh(); };
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      watcher.dispose();
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [roomId]);
  return state;
}
