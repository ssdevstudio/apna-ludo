import {
  type PlayerColor,
  TRACK_LENGTH,
  HOME_START,
  FINISH_PROGRESS,
  TOKENS_PER_PLAYER,
  SAFE_SQUARE_SET,
  STAR_SQUARE_SET,
  START_OFFSETS,
} from "./board.js";

export { PLAYER_COLORS, type PlayerColor, TRACK_LENGTH, HOME_START, FINISH_PROGRESS, TOKENS_PER_PLAYER } from "./board.js";
import { calculateSnakeMove, canMoveTokenSnake, SNAKE_BOARD_SIZE } from "./snake.js";

export type GamePhase = "playing" | "finished";
export type GameType = "ludo" | "snake";
export type GameMode = "classic" | "quick";
export type PlayerGameStatus = "active" | "won" | "forfeited" | "timed_out";

export interface TokenState {
  id: string;
  /**
   * For Ludo: -1: yard, 0..50: common track, 51..55: home lane, 56: home (FINISH_PROGRESS).
   * For Snake: 0: start/off-board, 1..100: tile on the 10x10 board.
   */
  progress: number;
}

export interface GamePlayer {
  id: string;
  name: string;
  color: PlayerColor;
  status: PlayerGameStatus;
  tokens: TokenState[];
  missedTurnCount?: number;
}

export interface LastAction {
  type: "rolled" | "moved" | "turn-skipped" | "forfeited";
  playerId: string;
  dice?: number;
  tokenId?: string;
  capturedTokenIds?: string[];
  starJumped?: boolean;
  reasonThreeSixes?: boolean;
  ladderClimbed?: { from: number; to: number };
  snakeBitten?: { from: number; to: number };
}

export interface GameState {
  gameType?: GameType;
  gameMode?: GameMode;
  phase: GamePhase;
  revision: number;
  players: GamePlayer[];
  currentPlayerId: string;
  dice: number | null;
  movableTokenIds: string[];
  consecutiveSixes: number;
  winners: string[];
  lastAction: LastAction | null;
  startTime?: number;
  tieBreakerActive?: boolean;
}

export class RuleError extends Error {
  constructor(
    public readonly code:
      | "GAME_FINISHED"
      | "NOT_YOUR_TURN"
      | "DICE_ALREADY_ROLLED"
      | "DICE_NOT_ROLLED"
      | "INVALID_DICE"
      | "INVALID_TOKEN"
      | "ILLEGAL_MOVE",
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "RuleError";
  }
}

export function createGame(
  players: ReadonlyArray<{ id: string; name: string; color: PlayerColor }>,
  gameType: GameType = "ludo",
  gameMode: GameMode = "classic"
): GameState {
  if (players.length < 2 || players.length > 4) {
    throw new Error("A game requires 2 to 4 players");
  }
  if (new Set(players.map((player) => player.id)).size !== players.length) {
    throw new Error("Player IDs must be unique");
  }
  if (new Set(players.map((player) => player.color)).size !== players.length) {
    throw new Error("Player colors must be unique");
  }

  const tokenCount = gameType === "snake" ? 1 : TOKENS_PER_PLAYER;
  const initialProgress = gameType === "snake" ? 0 : -1;

  return {
    gameType,
    gameMode,
    phase: "playing",
    revision: 0,
    players: players.map((player) => ({
      ...player,
      status: "active",
      tokens: Array.from({ length: tokenCount }, (_, index) => ({
        id: `${player.id}:${index}`,
        progress: initialProgress,
      })),
      missedTurnCount: 0,
    })),
    currentPlayerId: players[0]!.id,
    dice: null,
    movableTokenIds: [],
    consecutiveSixes: 0,
    winners: [],
    lastAction: null,
    startTime: Date.now(),
    tieBreakerActive: false,
  };
}

export function globalSquare(color: PlayerColor, progress: number): number | null {
  if (progress < 0 || progress >= HOME_START) return null;
  return (START_OFFSETS[color] + progress) % TRACK_LENGTH;
}

function activePlayers(state: GameState): GamePlayer[] {
  return state.players.filter((player) => player.status === "active");
}

function nextActivePlayerId(state: GameState, fromPlayerId: string): string {
  const start = state.players.findIndex((player) => player.id === fromPlayerId);
  for (let offset = 1; offset <= state.players.length; offset += 1) {
    const candidate = state.players[(start + offset) % state.players.length]!;
    if (candidate.status === "active") return candidate.id;
  }
  return fromPlayerId;
}


export function canMoveToken(
  state: GameState,
  playerId: string,
  tokenId: string,
  dice: number,
): boolean {
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) return false;
  const player = state.players.find((candidate) => candidate.id === playerId);
  const token = player?.tokens.find((candidate) => candidate.id === tokenId);
  if (!player || player.status !== "active" || !token) {
    return false;
  }

  if (state.gameType === "snake") {
    if (token.progress === SNAKE_BOARD_SIZE) return false;
    return canMoveTokenSnake(token.progress, dice);
  }

  if (token.progress === FINISH_PROGRESS) {
    return false;
  }

  const previousProgress = token.progress;
  const previousSquare = globalSquare(player.color, previousProgress);
  const isOnSafeSquare = previousSquare !== null && SAFE_SQUARE_SET.has(previousSquare);
  const tokensOnSquare = previousProgress >= 0
    ? player.tokens.filter((t) => t.progress === previousProgress).length
    : 1;
  const isBlobMove = tokensOnSquare >= 2 && !isOnSafeSquare && dice % 2 === 0;

  const distance = previousProgress === -1 ? (dice === 6 ? 0 : null) : (isBlobMove ? dice / 2 : dice);
  if (distance === null) return false;

  const finalDestination = previousProgress === -1 ? 0 : previousProgress + distance;
  if (finalDestination > FINISH_PROGRESS) return false;

  // Blockade check along path
  const startProgress = previousProgress === -1 ? 0 : previousProgress + 1;
  for (let step = startProgress; step <= finalDestination; step++) {
    const stepSquare = globalSquare(player.color, step);
    if (stepSquare !== null && !SAFE_SQUARE_SET.has(stepSquare)) {
      for (const opponent of state.players) {
        if (opponent.id === playerId) continue;
        let oppTokensOnSquare = 0;
        for (const oppToken of opponent.tokens) {
          if (globalSquare(opponent.color, oppToken.progress) === stepSquare) {
            oppTokensOnSquare++;
          }
        }
        if (oppTokensOnSquare >= 2) {
          // Single piece cannot pass through an opponent's blob in a single move, but CAN land on it.
          // A moving blob can pass through or land on (capture) an opponent's blob.
          if (!isBlobMove && step < finalDestination) {
            return false;
          }
        }
      }
    }
  }

  return true;
}

export function legalTokenIds(state: GameState, playerId: string, dice: number): string[] {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (!player) return [];

  return player.tokens
    .filter((token) => canMoveToken(state, playerId, token.id, dice))
    .map((token) => token.id);
}

function finishTurn(state: GameState, playerId: string, extraTurn: boolean): GameState {
  const remaining = activePlayers(state);
  if (remaining.length <= 1) {
    const solePlayer = remaining[0];
    const winners = solePlayer && !state.winners.includes(solePlayer.id) 
      ? [...state.winners, solePlayer.id] 
      : state.winners;
      
    return {
      ...state,
      phase: "finished",
      winners,
      dice: null,
      movableTokenIds: [],
      consecutiveSixes: 0,
    };
  }

  return {
    ...state,
    currentPlayerId: extraTurn ? playerId : nextActivePlayerId(state, playerId),
    dice: null,
    movableTokenIds: [],
    consecutiveSixes: extraTurn ? state.consecutiveSixes : 0,
  };
}

export function applyRoll(state: GameState, playerId: string, dice: number): GameState {
  if (state.phase !== "playing") throw new RuleError("GAME_FINISHED", "The game is finished");
  if (state.currentPlayerId !== playerId) throw new RuleError("NOT_YOUR_TURN", "It is not your turn");
  if (state.dice !== null) throw new RuleError("DICE_ALREADY_ROLLED", "Move before rolling again");
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) {
    throw new RuleError("INVALID_DICE", "Dice must be an integer from 1 to 6");
  }

  const consecutiveSixes = dice === 6 ? state.consecutiveSixes + 1 : 0;
  let next: GameState = {
    ...state,
    revision: state.revision + 1,
    consecutiveSixes,
    lastAction: { type: "rolled", playerId, dice },
  };

  if (consecutiveSixes === 3) {
    next = finishTurn(
      { ...next, lastAction: { type: "turn-skipped", playerId, dice, reasonThreeSixes: true } },
      playerId,
      false,
    );
    return next;
  }

  const movableTokenIds = legalTokenIds(next, playerId, dice);
  next = { ...next, dice, movableTokenIds };
  if (movableTokenIds.length === 0) {
    next = finishTurn(
      { ...next, lastAction: { type: "turn-skipped", playerId, dice } },
      playerId,
      false,
    );
  }
  return next;
}

export function applyMove(state: GameState, playerId: string, tokenId: string): GameState {
  if (state.phase !== "playing") throw new RuleError("GAME_FINISHED", "The game is finished");
  if (state.currentPlayerId !== playerId) throw new RuleError("NOT_YOUR_TURN", "It is not your turn");
  if (state.dice === null) throw new RuleError("DICE_NOT_ROLLED", "Roll before moving");
  if (!state.movableTokenIds.includes(tokenId)) {
    const exists = state.players.some((player) => player.tokens.some((token) => token.id === tokenId));
    throw new RuleError(exists ? "ILLEGAL_MOVE" : "INVALID_TOKEN", "That token cannot move");
  }

  const playerIndex = state.players.findIndex((player) => player.id === playerId);
  const player = state.players[playerIndex]!;
  const tokenIndex = player.tokens.findIndex((token) => token.id === tokenId);
  const previousProgress = player.tokens[tokenIndex]!.progress;

  if (state.gameType === "snake") {
    const moveResult = calculateSnakeMove(previousProgress, state.dice!);
    const players = state.players.map((candidate) => ({
      ...candidate,
      tokens: candidate.tokens.map((token) => ({ ...token })),
    }));
    players[playerIndex]!.tokens[tokenIndex]!.progress = moveResult.target;

    const winners = [...state.winners];
    let finished = false;
    const updatedPlayer = players[playerIndex]!;
    if (moveResult.target === SNAKE_BOARD_SIZE) {
      updatedPlayer.status = "won";
      winners.push(playerId);
      finished = true;
    }

    const next: GameState = {
      ...state,
      players,
      winners,
      revision: state.revision + 1,
      lastAction: {
        type: "moved",
        playerId,
        tokenId,
        dice: state.dice!,
        ladderClimbed: moveResult.ladder,
        snakeBitten: moveResult.snake,
      },
    };

    if (finished) {
      return finishTurn(next, playerId, false);
    }
    const extraTurn = state.dice === 6;
    return finishTurn(next, playerId, extraTurn);
  }
  
  const previousSquare = globalSquare(player.color, previousProgress);
  const isOnSafeSquare = previousSquare !== null && SAFE_SQUARE_SET.has(previousSquare);
  const tokensOnSquare = previousProgress >= 0
    ? player.tokens.filter((t) => t.progress === previousProgress).length
    : 1;
  const isBlobMove = tokensOnSquare >= 2 && !isOnSafeSquare && state.dice! % 2 === 0;

  const distance = isBlobMove ? state.dice! / 2 : state.dice!;
  const diceDestination = previousProgress === -1 ? 0 : previousProgress + distance;

  let finalDestination = diceDestination;

  const players = state.players.map((candidate) => ({
    ...candidate,
    tokens: candidate.tokens.map((token) => ({ ...token })),
  }));

  if (isBlobMove) {
    for (let i = 0; i < players[playerIndex]!.tokens.length; i++) {
      if (players[playerIndex]!.tokens[i]!.progress === previousProgress) {
        players[playerIndex]!.tokens[i]!.progress = finalDestination;
      }
    }
  } else {
    players[playerIndex]!.tokens[tokenIndex]!.progress = finalDestination;
  }

  const destinationSquare = globalSquare(player.color, finalDestination);
  const capturedTokenIds: string[] = [];
  if (destinationSquare !== null && !SAFE_SQUARE_SET.has(destinationSquare)) {
    for (const opponent of players) {
      if (opponent.id === playerId) continue;

      const opponentTokensHere = opponent.tokens.filter(t => globalSquare(opponent.color, t.progress) === destinationSquare);

      if (opponentTokensHere.length === 1 && !isBlobMove) {
        // Single piece captures single piece
        capturedTokenIds.push(opponentTokensHere[0]!.id);
        opponentTokensHere[0]!.progress = -1;
      } else if (opponentTokensHere.length >= 1 && isBlobMove) {
        // Blob captures anything (single piece or opponent blob)
        for (const t of opponentTokensHere) {
          capturedTokenIds.push(t.id);
          t.progress = -1;
        }
      }
      // If single piece lands on opponent blob (opponentTokensHere.length >= 2 && !isBlobMove), they coexist! No capture.
    }
  }

  let winners = [...state.winners];
  let finished = false;
  const updatedPlayer = players[playerIndex]!;
  const tokensNeededToWin = state.gameMode === "quick" ? 2 : TOKENS_PER_PLAYER;
  const finishedTokensCount = updatedPlayer.tokens.filter((token) => token.progress === FINISH_PROGRESS).length;
  
  if (state.tieBreakerActive && updatedPlayer.tokens.some((token) => token.progress === FINISH_PROGRESS)) {
    updatedPlayer.status = "won";
    winners.push(playerId);
    finished = true;
  } else if (finishedTokensCount >= tokensNeededToWin) {
    updatedPlayer.status = "won";
    winners.push(playerId);
    finished = true;
  }

  const starJumped =
    destinationSquare !== null &&
    SAFE_SQUARE_SET.has(destinationSquare) &&
    previousProgress >= 0 &&
    finalDestination < FINISH_PROGRESS;

  let next: GameState = {
    ...state,
    players,
    winners,
    revision: state.revision + 1,
    lastAction: { type: "moved", playerId, tokenId, capturedTokenIds, ...(starJumped ? { starJumped: true } : {}) },
  };

  const extraTurn = !finished && (state.dice === 6 || capturedTokenIds.length > 0 || finalDestination === FINISH_PROGRESS);
  next = finishTurn(next, playerId, extraTurn);
  return next;
}

export function skipPlayerTurn(state: GameState, playerId: string): GameState {
  if (state.phase !== "playing") return state;
  if (state.currentPlayerId !== playerId) return state;

  let next = {
    ...state,
    revision: state.revision + 1,
    players: state.players.map(p =>
      p.id === playerId ? { ...p, missedTurnCount: (p.missedTurnCount ?? 0) + 1 } : p
    ),
  };

  const missingPlayer = next.players.find(p => p.id === playerId);
  if (missingPlayer && (missingPlayer.missedTurnCount ?? 0) >= 5) {
    next = forfeitPlayer(next, playerId);
  } else {
    next = finishTurn(
      { ...next, lastAction: { type: "turn-skipped", playerId, dice: state.dice ?? undefined } },
      playerId,
      false,
    );
  }
  return next;
}

export function forfeitPlayer(state: GameState, playerId: string): GameState {
  if (state.phase !== "playing") return state;
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (!player || player.status !== "active") return state;

  const players = state.players.map((candidate) =>
    candidate.id === playerId
      ? { ...candidate, status: ((player.missedTurnCount ?? 0) >= 5 ? "timed_out" : "forfeited") as PlayerGameStatus }
      : candidate,
  );
  let next: GameState = {
    ...state,
    players,
    revision: state.revision + 1,
    lastAction: { type: "forfeited", playerId },
  };
  if (state.currentPlayerId === playerId) next = finishTurn(next, playerId, false);
  else if (activePlayers(next).length <= 1) next = finishTurn(next, state.currentPlayerId, true);
  return next;
}

function forwardTrackDistance(fromSquare: number, toSquare: number): number {
  return (toSquare - fromSquare + TRACK_LENGTH) % TRACK_LENGTH;
}

/**
 * Scores all legal moves using Ludo King heuristics (finish, capture, safe zone,
 * yard exit, home-lane entry, and threat avoidance) to choose the best bot move.
 */
export function chooseBestBotMove(state: GameState, playerId: string): string | null {
  const player = state.players.find((p) => p.id === playerId);
  const dice = state.dice;
  if (!player || dice === null) return null;

  const movable = state.movableTokenIds.length > 0
    ? state.movableTokenIds
    : legalTokenIds(state, playerId, dice);
  if (movable.length === 0) return null;
  if (movable.length === 1) return movable[0]!;

  if (state.gameType === "snake") {
    let bestId = movable[0]!;
    let bestScore = -Infinity;
    for (const id of movable) {
      const token = player.tokens.find((t) => t.id === id);
      if (!token) continue;
      const move = calculateSnakeMove(token.progress, dice);
      let score = move.target * 2;
      if (move.target === SNAKE_BOARD_SIZE) score += 10000;
      if (move.ladder) score += 500 + (move.ladder.to - move.ladder.from) * 10;
      if (move.snake) score -= 500 + (move.snake.from - move.snake.to) * 10;
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    return bestId;
  }

  let bestId = movable[0]!;
  let bestScore = -Infinity;

  for (const id of movable) {
    const token = player.tokens.find((t) => t.id === id);
    if (!token) continue;

    const prevProg = token.progress;
    const prevSquare = globalSquare(player.color, prevProg);
    const isOnSafe = prevSquare !== null && SAFE_SQUARE_SET.has(prevSquare);
    const tokensHere = prevProg >= 0
      ? player.tokens.filter((t) => t.progress === prevProg).length
      : 1;
    const isBlobMove = tokensHere >= 2 && !isOnSafe && dice % 2 === 0;
    const dist = prevProg === -1 ? 0 : isBlobMove ? dice / 2 : dice;
    const destProg = prevProg === -1 ? 0 : prevProg + dist;
    const destSquare = globalSquare(player.color, destProg);
    const destIsSafe = destSquare !== null && SAFE_SQUARE_SET.has(destSquare);

    let score = prevProg * 2;

    if (destProg === FINISH_PROGRESS) {
      score += 2200; // Pocket token into Home (+ bonus roll)
    }
    if (prevProg === -1) {
      score += 700; // Bring token out of yard on 6
    }
    if (prevProg < HOME_START && destProg >= HOME_START && destProg < FINISH_PROGRESS) {
      score += 520; // Enter safe personal home lane
    }

    // Check captures & threats on destination square
    if (destSquare !== null) {
      let captureGain = 0;
      let threatenedAtDest = false;
      for (const opp of state.players) {
        if (opp.id === playerId || opp.status !== "active") continue;
        const oppHere = opp.tokens.filter((ot) => globalSquare(opp.color, ot.progress) === destSquare);
        if (!destIsSafe && ((oppHere.length === 1 && !isBlobMove) || (oppHere.length >= 1 && isBlobMove))) {
          const maxOppProg = Math.max(...oppHere.map((ot) => ot.progress));
          captureGain = Math.max(captureGain, 1400 + maxOppProg * 8);
        }
        if (!destIsSafe) {
          for (const ot of opp.tokens) {
            const os = globalSquare(opp.color, ot.progress);
            if (os !== null) {
              const gap = forwardTrackDistance(os, destSquare);
              if (gap >= 1 && gap <= 6) threatenedAtDest = true;
            }
          }
        }
      }
      score += captureGain;
      if (destIsSafe) score += 450;
      if (threatenedAtDest) score -= 220;
    }

    // Escape threat if currently exposed, or avoid leaving safe cell unnecessarily
    if (prevSquare !== null) {
      if (isOnSafe && destProg < HOME_START) {
        score -= 180;
      } else if (!isOnSafe) {
        const currentlyExposed = state.players.some((opp) => {
          if (opp.id === playerId || opp.status !== "active") return false;
          return opp.tokens.some((ot) => {
            const os = globalSquare(opp.color, ot.progress);
            if (os === null) return false;
            const gap = forwardTrackDistance(os, prevSquare);
            return gap >= 1 && gap <= 6;
          });
        });
        if (currentlyExposed) score += 260;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}
