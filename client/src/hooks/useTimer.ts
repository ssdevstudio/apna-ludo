import { useState, useEffect, useRef } from "react";
import { RoomSnapshot } from "@apna-ludo/shared";

export function useTimer(_isMyTurn: boolean, snapshot: RoomSnapshot | null): { timeLeft: number; timerRunning: boolean } {
  const [timeLeft, setTimeLeft] = useState(10);
  const prevTurnKey = useRef<string | null>(null);
  const currentPlayerId = snapshot?.game?.currentPlayerId ?? null;
  const diceState = snapshot?.game?.dice ?? null;
  const phase = snapshot?.game?.phase;
  const turnKey = currentPlayerId ? `${currentPlayerId}:${diceState === null ? "roll" : "move"}` : null;

  // Reset timer whenever active player or turn phase changes (roll vs move)
  useEffect(() => {
    if (!snapshot?.game || phase !== "playing") {
      setTimeLeft(10);
      prevTurnKey.current = null;
      return;
    }
    if (turnKey !== prevTurnKey.current) {
      prevTurnKey.current = turnKey;
      setTimeLeft(10);
    }
  }, [turnKey, phase]); // eslint-disable-line

  // Live 1s countdown for whichever player is currently thinking
  useEffect(() => {
    if (!snapshot?.game || phase !== "playing" || !currentPlayerId) return;
    const id = setInterval(() => {
      setTimeLeft(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [turnKey, phase]); // eslint-disable-line

  return { timeLeft, timerRunning: phase === "playing" && Boolean(currentPlayerId) && timeLeft > 0 };
}
