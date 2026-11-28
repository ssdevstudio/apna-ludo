import { GamePlayer, RoomPlayerSnapshot, PlayerColor, FINISH_PROGRESS } from "@apna-ludo/shared";
import { Die } from "./Dice";
import { tr } from "../../utils/i18n";
import { COLOR_HEX } from "../../utils/constants";
import { getProgression, VipFrame } from "../../utils/progression";

import { PlayerTurnIndicator } from "./PlayerTurnIndicator";

/** Snake-style timer bar — animated depleting bar like Ludo King */
function SnakeTimerBar({ fraction }: { fraction: number }) {
  const pct = Math.max(0, Math.min(1, fraction)) * 100;
  const danger = fraction <= 0.3;
  const warn = fraction <= 0.6 && fraction > 0.3;
  const color = danger ? "var(--red)" : warn ? "var(--yellow)" : "var(--green)";
  return (
    <div className="snake-bar-wrap" aria-hidden="true">
      <div className="snake-bar-fill" style={{ width: `${pct}%`, background: color }}>
        <div className="snake-bar-head" />
      </div>
    </div>
  );
}

export function PlayerCorner({
  player,
  position,
  isActive,
  diceValue,
  isRolling,
  canRoll,
  canMove,
  onRoll,
  avatar,
  timeLeft,
  missedCount,
  hideDice = false,
  isMe = false,
  vipFrame,
}: {
  player?: GamePlayer | RoomPlayerSnapshot;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  isActive: boolean;
  diceValue: number | null;
  isRolling: boolean;
  canRoll: boolean;
  canMove: boolean;
  onRoll: () => void;
  avatar: string;
  timeLeft?: number;
  missedCount?: number;
  hideDice?: boolean;
  isMe?: boolean;
  vipFrame?: VipFrame;
}) {
  if (!player) {
    return <div className={`player-corner corner-${position} empty`}></div>;
  }

  const isBot = player.id.startsWith("bot-");
  const av = isBot ? "🤖" : (avatar || player.name[0]);
  const activeVip = vipFrame ?? (isMe ? (getProgression().vipFrame ?? "none") : "none");

  const validTime = timeLeft !== undefined ? Math.max(0, Math.min(10, timeLeft)) : 10;
  const timerPct = validTime / 10;
  const dashArray = 144.5;
  const dashOffset = dashArray * (1 - timerPct);

  return (
    <div className={`player-corner corner-${position} corner-${player.color} ${isActive ? "active" : ""}`}>
      <div className="corner-profile" title={player.name} aria-label={player.name}>
        <div className="avatar-ring-container">
          <span className={`avatar vip-ring-${isBot ? "none" : activeVip}`} style={{ background: COLOR_HEX[player.color as PlayerColor] }}>{av}</span>
          {isActive && timeLeft !== undefined && (
            <svg className="avatar-timer-svg" viewBox="0 0 52 52">
              <circle
                className="avatar-timer-bg"
                cx="26"
                cy="26"
                r="23"
              />
              <circle
                className={`avatar-timer-progress ${timeLeft <= 3 ? "timer-danger" : timeLeft <= 6 ? "timer-warn" : "timer-good"}`}
                cx="26"
                cy="26"
                r="23"
                style={{
                  strokeDasharray: dashArray,
                  strokeDashoffset: dashOffset,
                }}
              />
            </svg>
          )}
        </div>
      </div>

      {missedCount !== undefined && (
        <div className="corner-dots-wrap">
          <span className="corner-dots">
            {[0,1,2,3,4].map(i => (
              <span key={i} className={`miss-dot ${i < missedCount ? "miss-dot--red" : "miss-dot--green"}`} />
            ))}
          </span>
        </div>
      )}

      {isActive && isMe && timeLeft !== undefined && timeLeft <= 4 && timeLeft > 0 && (
        <span className="turn-urgency-badge" title="Hurry! Time running out">
          ⏱️ {timeLeft}s
        </span>
      )}

      {isActive && isMe && (canRoll || canMove) && (
        <span className="turn-prompt-pill" aria-hidden="true">
          {canRoll ? "TAP DICE" : "PICK TOKEN"}
        </span>
      )}

      {isActive && (canRoll || canMove) && (
        <PlayerTurnIndicator
          color={player.color as PlayerColor}
          direction={position.includes('left') ? 'right' : 'left'}
        />
      )}

      {!hideDice && (
        <div className={`corner-dice ${isActive && (canRoll || canMove || isRolling) ? 'dice-active' : ''}`}>
          <div className="dice-tray-cushion">
            <button
              className="corner-roll-btn"
              onClick={onRoll}
              disabled={!canRoll && !canMove}
            >
              <Die value={diceValue ?? 1} rolling={isRolling} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PlayerSeat({
  player, active, avatar, timeLeft, missedCount
}: {
  player?:RoomPlayerSnapshot; active?:boolean; avatar?:string;
  timeLeft?:number; missedCount?:number;
}) {
  if (!player) return <div className="player-seat empty-seat"><span>+</span><div><b>Open seat</b><small>Waiting for player</small></div></div>;
  const dots = [0,1,2,3,4].map(i => (
    <span key={i} className={`miss-dot ${missedCount !== undefined && i < missedCount ? "miss-dot--red" : "miss-dot--green"}`} />
  ));
  return <div className={`player-seat seat-${player.color} ${active?"active-seat":""}`}>
    <span className="avatar" style={{background:COLOR_HEX[player.color]}}>
      {(player as any).isBot?"🤖":avatar??player.name[0]}
      {active && timeLeft !== undefined && timeLeft <= 10 && (
        <span className={`timer-outer-ring ${timeLeft <= 3 ? "timer-danger" : timeLeft <= 6 ? "timer-warn" : ""}`} style={{'--timer-pct': `${(timeLeft/10)*100}%`} as any} />
      )}
    </span>
    <div className="seat-info">
      <div className="seat-top">
        <b className="seat-name">{player.name}</b>
        {player.isHost && <sup className="host-badge"> HOST</sup>}
      </div>
      <small>{player.connected ? (player.ready ? tr("ready") : tr("unready")) : tr("reconnecting")}</small>
      <div className="seat-dots">{dots}</div>
    </div>
    {active && <div className="turn-pip-wrap">
      <span className="turn-pip">TURN</span>
    </div>}
  </div>;
}

export function PlayerRankItem({ p, i, winners, playerId, avatar }: { p: GamePlayer, i: number, winners: string[], playerId: string | null, avatar: string }) {
  const homeCount = p.tokens.filter((t: any)=>t.progress===FINISH_PROGRESS).length;
  const isBot = p.id.startsWith("bot-");
  const av = isBot ? "🤖" : avatar;
  const stat = p.status==="won" ? "🏆 Finished" : p.status==="forfeited" ? "Forfeited" : p.status==="timed_out" ? "Timed Out" : homeCount + " home";
  return <li key={p.id}><b>{i+1}</b><span className="avatar" style={{background:COLOR_HEX[p.color as PlayerColor]}}>{av}</span><strong>{p.name}{isBot?" 🤖":""}{p.id===playerId?" (You)":""}</strong><small>{stat}</small></li>;
}
