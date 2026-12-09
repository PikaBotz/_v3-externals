// "for:anya.v3:all@>=3.4.0"
/**
 * Shared All-in-One External Casino Pack Core for AnyaBotV3 (>=3.4.0).
 *
 * Includes 6 balanced, positive-wallet-only, crash-resistant games:
 *   1. High-Low   (multi-turn streak, 15m timeout, outage-safe auto-cashout, card thumbnail)
 *   2. Dice       (2d6 Low / High / Lucky 7 / Exact 2-12, exact 95.0% RTP)
 *   3. Wheel      (European Roulette 0-36, 94.6%–96.3% RTP, neon wheel thumbnail)
 *   4. Cups       (3-shell gem hunt, 2.85x, 5m auto-pick timeout, 1-step or 2-step)
 *   5. Baccarat   (Authentic Punto Banco 3rd-card rules, Player/Banker/Tie)
 *   6. Scratch    (Bronze/Silver/Gold 3x3 tickets with Cash + rare Mystery Box drops, 10m timeout)
 *
 * All mutations run inside `withUserLock` with `writeShield: false` and share
 * AnyaBotV3's unified `casinoStats`, `ecoHistory`, `casinoNotices`, and daily EXP/RP caps.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { ASSETS_DIR } from "#core/paths.js";
import { detectContainerMemoryMB, heavy } from "#core/resources.js";
import { runWithPlatform } from "#core/platform-db.js";
import { Leveling } from "#core/leveling/index.js";
import { registerActivityProvider } from "#core/activity-guard.js";
import {
  SHOP_BOXES,
  appendHistoryEntry,
  appendPendingNotice,
  cleanUserId,
  formatCash,
  getUtcDayKey,
  getWallet,
  loadEconomyUser,
  makeTxId,
  normalizePlatform,
  saveEconomyUser,
  withUserLock,
} from "#core/economy/index.js";
import {
  CARD_SUITS,
  CASINO_RULES,
  computeCasinoRewardBundle,
  formatSignedCash,
  isCasinoLevelingEnabled,
  validateCasinoBet,
} from "#core/casino/index.js";

const PACK_DOC_ID = "casino_pack_sessions";
const PRUNE_AFTER_MS = 24 * 60 * 60_000;
const LOW_RAM_MB = 768;

export const PACK_RULES = Object.freeze({
  HIGHLOW_TIMEOUT_MS: 15 * 60_000,
  HIGHLOW_AFK_FEE_RATE: 0.10,
  HIGHLOW_MAX_MULTIPLIER: 25.0,

  CUPS_TIMEOUT_MS: 5 * 60_000,
  CUPS_MULTIPLIER: 2.85,

  SCRATCH_TIMEOUT_MS: 10 * 60_000,

  DICE_LOW_HIGH_MULT: 2.28,
  DICE_SEVEN_MULT: 5.70,

  WHEEL_EVEN_MONEY_MULT: 1.98,
  WHEEL_DOZEN_MULT: 2.95,
  WHEEL_STRAIGHT_MULT: 35.0,

  BACCARAT_PLAYER_MULT: 1.95,
  BACCARAT_BANKER_MULT: 1.92,
  BACCARAT_TIE_MULT: 9.0,
});

export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18,
  19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const DICE_EXACT_COUNTS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
const DICE_FACES = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];

export const SCRATCH_TIERS = Object.freeze({
  bronze: {
    id: "bronze",
    label: "Bronze Ticket",
    emoji: "🥉",
    cost: 500,
    outcomes: [
      { id: "miss",  weight: 56, mult: 0,   symbol: "💨", label: "No Match",  boxId: null },
      { id: "small", weight: 25, mult: 1.4, symbol: "🍀", label: "Lucky 3×",  boxId: null },
      { id: "med",   weight: 13, mult: 2.2, symbol: "💰", label: "Cash Trio", boxId: null },
      { id: "big",   weight: 4,  mult: 3.5, symbol: "💎", label: "Gem Trio!", boxId: "mysterybox_common" },
      { id: "mega",  weight: 2,  mult: 5.5, symbol: "👑", label: "JACKPOT!",  boxId: "mysterybox_rare" },
    ],
  },
  silver: {
    id: "silver",
    label: "Silver Ticket",
    emoji: "🥈",
    cost: 2_500,
    outcomes: [
      { id: "miss",  weight: 56, mult: 0,   symbol: "💨", label: "No Match",  boxId: null },
      { id: "small", weight: 25, mult: 1.4, symbol: "🍀", label: "Lucky 3×",  boxId: null },
      { id: "med",   weight: 13, mult: 2.2, symbol: "💰", label: "Cash Trio", boxId: null },
      { id: "big",   weight: 4,  mult: 3.5, symbol: "💎", label: "Gem Trio!", boxId: "mysterybox_rare" },
      { id: "mega",  weight: 2,  mult: 5.5, symbol: "👑", label: "JACKPOT!",  boxId: "mysterybox_epic" },
    ],
  },
  gold: {
    id: "gold",
    label: "Gold Ticket",
    emoji: "🥇",
    cost: 10_000,
    outcomes: [
      { id: "miss",  weight: 56, mult: 0,   symbol: "💨", label: "No Match",  boxId: null },
      { id: "small", weight: 25, mult: 1.4, symbol: "🍀", label: "Lucky 3×",  boxId: null },
      { id: "med",   weight: 13, mult: 2.2, symbol: "💰", label: "Cash Trio", boxId: null },
      { id: "big",   weight: 4,  mult: 3.5, symbol: "💎", label: "Gem Trio!", boxId: "mysterybox_epic" },
      { id: "mega",  weight: 2,  mult: 5.5, symbol: "👑", label: "JACKPOT!",  boxId: "mysterybox_premium" },
    ],
  },
});

const FONT_SANS = `"ArchivoBlack-Regular", "SF-Pro", "Noto Sans", "DejaVu Sans", sans-serif`;
const FONT_CLEAN = `"SF-Pro", "Noto Sans", "DejaVu Sans", sans-serif`;

const archivoPath = path.join(ASSETS_DIR, "fonts", "ArchivoBlack-Regular.ttf");
if (fs.existsSync(archivoPath)) {
  try { GlobalFonts.registerFromPath(archivoPath, "ArchivoBlack-Regular"); } catch {}
}

const packLocks = new Map();
const packTimers = new Map();
const packTransports = new Map();

function secureInt(min, max) {
  return crypto.randomInt(min, max + 1);
}

function pickWeighted(list) {
  const total = list.reduce((s, it) => s + Number(it.weight || 0), 0);
  let r = crypto.randomInt(0, total);
  for (const it of list) {
    r -= Number(it.weight || 0);
    if (r < 0) return it;
  }
  return list[list.length - 1];
}

async function withPackLock(platform, fn) {
  const plat = normalizePlatform(platform);
  while (packLocks.get(plat)) {
    await new Promise((r) => setTimeout(r, 20));
  }
  packLocks.set(plat, true);
  try {
    return await fn();
  } finally {
    packLocks.delete(plat);
  }
}

export function registerCasinoPackTransport(platform, callbacks) {
  packTransports.set(normalizePlatform(platform), callbacks || {});
}

function pTimerKey(plat, kind, uid) {
  return `${normalizePlatform(plat)}:${kind}:${uid}`;
}

function clearPackTimer(key) {
  const h = packTimers.get(key);
  if (h) {
    clearTimeout(h);
    packTimers.delete(key);
  }
}

function schedulePackTimer(key, delayMs, fn) {
  clearPackTimer(key);
  const safe = Math.max(250, Math.min(2_147_000_000, Math.floor(delayMs)));
  const h = setTimeout(() => {
    packTimers.delete(key);
    void Promise.resolve(fn()).catch((err) => {
      global.logIt?.warn?.(`CasinoPack timer '${key}' failed: ${err?.message || err}`, { label: "[CASINO-PACK]" });
    });
  }, safe);
  h.unref?.();
  packTimers.set(key, h);
}

async function loadPackState(platform) {
  const plat = normalizePlatform(platform);
  const doc = await runWithPlatform(plat, () =>
    global.db.get({ category: `CASINO.${plat}`, id: PACK_DOC_ID }),
  );
  return {
    highlow: doc?.highlow && typeof doc.highlow === "object" ? { ...doc.highlow } : {},
    cups: doc?.cups && typeof doc.cups === "object" ? { ...doc.cups } : {},
    scratch: doc?.scratch && typeof doc.scratch === "object" ? { ...doc.scratch } : {},
  };
}

async function savePackState(platform, state) {
  const plat = normalizePlatform(platform);
  const now = Date.now();
  const prune = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (!v) continue;
      if (v.status && v.status !== "ACTIVE" && v.settledAt && now - v.settledAt > PRUNE_AFTER_MS) continue;
      out[k] = v;
    }
    return out;
  };
  await runWithPlatform(plat, () =>
    global.db.create({
      category: `CASINO.${plat}`,
      id: PACK_DOC_ID,
      data: {
        highlow: prune(state.highlow),
        cups: prune(state.cups),
        scratch: prune(state.scratch),
      },
      writeShield: false,
    }),
  );
}

function updateSharedCasinoStats(rawStats, { wager = 0, payout = 0, result = "loss", expWant = 0, rpWant = 0, nowMs = Date.now() }) {
  const s = rawStats && typeof rawStats === "object" ? { ...rawStats } : {};
  const stats = {
    gamesPlayed: Math.max(0, Math.floor(Number(s.gamesPlayed) || 0)),
    wins: Math.max(0, Math.floor(Number(s.wins) || 0)),
    losses: Math.max(0, Math.floor(Number(s.losses) || 0)),
    pushes: Math.max(0, Math.floor(Number(s.pushes) || 0)),
    totalWagered: Math.max(0, Math.floor(Number(s.totalWagered) || 0)),
    totalReturned: Math.max(0, Math.floor(Number(s.totalReturned) || 0)),
    biggestWin: Math.max(0, Math.floor(Number(s.biggestWin) || 0)),
    dailyDayKey: typeof s.dailyDayKey === "string" ? s.dailyDayKey : "",
    dailyExpEarned: Math.max(0, Math.floor(Number(s.dailyExpEarned) || 0)),
    dailyRpEarned: Math.max(0, Math.floor(Number(s.dailyRpEarned) || 0)),
  };

  const dayKey = getUtcDayKey(nowMs);
  if (stats.dailyDayKey !== dayKey) {
    stats.dailyDayKey = dayKey;
    stats.dailyExpEarned = 0;
    stats.dailyRpEarned = 0;
  }

  stats.gamesPlayed += 1;
  stats.totalWagered += Math.max(0, Math.floor(wager));
  stats.totalReturned += Math.max(0, Math.floor(payout));
  if (result === "win") stats.wins += 1;
  else if (result === "push") stats.pushes += 1;
  else stats.losses += 1;

  const profit = Math.max(0, Math.floor(payout) - Math.floor(wager));
  if (profit > stats.biggestWin) stats.biggestWin = profit;

  const expAwarded = Math.min(Math.max(0, Math.floor(expWant)), Math.max(0, CASINO_RULES.DAILY_EXP_CAP - stats.dailyExpEarned));
  const rpAwarded = Math.min(Math.max(0, Math.floor(rpWant)), Math.max(0, CASINO_RULES.DAILY_RP_CAP - stats.dailyRpEarned));
  stats.dailyExpEarned += expAwarded;
  stats.dailyRpEarned += rpAwarded;

  return { stats, expAwarded, rpAwarded };
}

async function grantRewards(platform, userId, userDoc, expAwarded, rpAwarded) {
  if (expAwarded <= 0 && rpAwarded <= 0) return { expAwarded: 0, rpAwarded: 0, wallet: getWallet(userDoc) };
  try {
    let finalWallet = getWallet(userDoc);
    await runWithPlatform(normalizePlatform(platform), async () => {
      const lvl = new Leveling(cleanUserId(userId), userDoc);
      if (expAwarded > 0) await lvl.addExp(expAwarded);
      if (rpAwarded > 0) await lvl.addRp(rpAwarded);
      finalWallet = getWallet(lvl.user);
    });
    return { expAwarded, rpAwarded, wallet: finalWallet };
  } catch {
    return { expAwarded: 0, rpAwarded: 0, wallet: getWallet(userDoc) };
  }
}

/* =========================================================================
 *  1. DICE (2d6 — Low / High / Lucky 7 / Exact 2..12 — Exact 95.0% RTP)
 * ========================================================================= */

export function parseDicePick(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return null;
  if (["low", "lo", "l", "under"].includes(s)) {
    return { kind: "low", label: "Low (2–6)", multiplier: PACK_RULES.DICE_LOW_HIGH_MULT };
  }
  if (["high", "hi", "h", "over"].includes(s)) {
    return { kind: "high", label: "High (8–12)", multiplier: PACK_RULES.DICE_LOW_HIGH_MULT };
  }
  if (["seven", "lucky7", "7"].includes(s)) {
    return { kind: "exact", target: 7, label: "Lucky 7", multiplier: PACK_RULES.DICE_SEVEN_MULT };
  }
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    if (n >= 2 && n <= 12) {
      const mult = Math.round((34.2 / DICE_EXACT_COUNTS[n]) * 100) / 100;
      return { kind: "exact", target: n, label: `Exact ${n}`, multiplier: mult };
    }
  }
  return null;
}

export async function playDice(platform, userId, rawBet, rawPick, { nowMs = Date.now() } = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  const pick = parseDicePick(rawPick);
  if (!pick) {
    return { ok: false, reason: "Pick `low` (2–6), `high` (8–12), `7`, or an exact sum `2–12`." };
  }

  return withUserLock(plat, uid, async () => {
    const user = await loadEconomyUser(plat, uid);
    const wallet = getWallet(user);
    const check = validateCasinoBet(rawBet, wallet, { maxBet: CASINO_RULES.MAX_SOLO_BET });
    if (!check.ok) return { ok: false, reason: check.reason };

    const bet = check.bet;
    const d1 = secureInt(1, 6);
    const d2 = secureInt(1, 6);
    const sum = d1 + d2;
    const won =
      pick.kind === "low"
        ? sum <= 6
        : pick.kind === "high"
          ? sum >= 8
          : sum === pick.target;

    const payout = won ? Math.floor(bet * pick.multiplier) : 0;
    const delta = payout - bet;
    const nextWallet = wallet + delta;
    const txId = makeTxId("DC");

    const lvlOn = await isCasinoLevelingEnabled(plat);
    const wanted = lvlOn
      ? computeCasinoRewardBundle({ tier: "solo", bet, payout, won, isJackpot: won && pick.multiplier >= 10 })
      : { expWant: 0, rpWant: 0 };
    const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
      wager: bet,
      payout,
      result: won ? "win" : "loss",
      expWant: wanted.expWant,
      rpWant: wanted.rpWant,
      nowMs,
    });

    const ecoHistory = appendHistoryEntry(user.ecoHistory, {
      txId,
      type: won ? "casino_win" : "casino_loss",
      delta,
      note: `Dice (${pick.label} → ${d1}+${d2}=${sum})`,
      at: nowMs,
    });

    await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory });
    const granted = await grantRewards(plat, uid, { ...user, money: nextWallet }, expAwarded, rpAwarded);

    return {
      ok: true,
      txId,
      bet,
      pick,
      d1,
      d2,
      faces: `${DICE_FACES[d1]} ${DICE_FACES[d2]}`,
      sum,
      won,
      payout,
      delta,
      wallet: granted.wallet,
      expAwarded: granted.expAwarded,
      rpAwarded: granted.rpAwarded,
    };
  });
}

/* =========================================================================
 *  2. WHEEL (European Roulette 0..36 — 94.6%–96.3% RTP + Canvas Wheel)
 * ========================================================================= */

export function getPocketColor(num) {
  if (num === 0) return "green";
  return RED_NUMBERS.has(num) ? "red" : "black";
}

export function parseWheelPick(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return null;
  if (["red", "r", "🔴"].includes(s)) return { kind: "color", value: "red", label: "Red", multiplier: PACK_RULES.WHEEL_EVEN_MONEY_MULT };
  if (["black", "b", "⚫"].includes(s)) return { kind: "color", value: "black", label: "Black", multiplier: PACK_RULES.WHEEL_EVEN_MONEY_MULT };
  if (["green", "g", "0", "🟢"].includes(s)) return { kind: "straight", value: 0, label: "Green 0", multiplier: PACK_RULES.WHEEL_STRAIGHT_MULT };
  if (["odd"].includes(s)) return { kind: "parity", value: "odd", label: "Odd", multiplier: PACK_RULES.WHEEL_EVEN_MONEY_MULT };
  if (["even"].includes(s)) return { kind: "parity", value: "even", label: "Even", multiplier: PACK_RULES.WHEEL_EVEN_MONEY_MULT };
  if (["low", "1-18"].includes(s)) return { kind: "half", value: "low", label: "Low (1–18)", multiplier: PACK_RULES.WHEEL_EVEN_MONEY_MULT };
  if (["high", "19-36"].includes(s)) return { kind: "half", value: "high", label: "High (19–36)", multiplier: PACK_RULES.WHEEL_EVEN_MONEY_MULT };
  if (["1st", "1-12", "d1"].includes(s)) return { kind: "dozen", value: 1, label: "1st Dozen (1–12)", multiplier: PACK_RULES.WHEEL_DOZEN_MULT };
  if (["2nd", "13-24", "d2"].includes(s)) return { kind: "dozen", value: 2, label: "2nd Dozen (13–24)", multiplier: PACK_RULES.WHEEL_DOZEN_MULT };
  if (["3rd", "25-36", "d3"].includes(s)) return { kind: "dozen", value: 3, label: "3rd Dozen (25–36)", multiplier: PACK_RULES.WHEEL_DOZEN_MULT };
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    if (n >= 0 && n <= 36) return { kind: "straight", value: n, label: `Number ${n}`, multiplier: PACK_RULES.WHEEL_STRAIGHT_MULT };
  }
  return null;
}

export async function playWheel(platform, userId, rawBet, rawPick, { nowMs = Date.now() } = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  const pick = parseWheelPick(rawPick);
  if (!pick) {
    return { ok: false, reason: "Pick `red`, `black`, `green`, `odd`, `even`, `low`, `high`, `1st`/`2nd`/`3rd`, or `0–36`." };
  }

  return withUserLock(plat, uid, async () => {
    const user = await loadEconomyUser(plat, uid);
    const wallet = getWallet(user);
    const check = validateCasinoBet(rawBet, wallet, { maxBet: CASINO_RULES.MAX_SOLO_BET });
    if (!check.ok) return { ok: false, reason: check.reason };

    const bet = check.bet;
    const landed = secureInt(0, 36);
    const color = getPocketColor(landed);
    let won = false;
    if (pick.kind === "color") won = color === pick.value;
    else if (pick.kind === "parity") won = landed !== 0 && (pick.value === "odd" ? landed % 2 === 1 : landed % 2 === 0);
    else if (pick.kind === "half") won = landed !== 0 && (pick.value === "low" ? landed <= 18 : landed >= 19);
    else if (pick.kind === "dozen") won = landed >= (pick.value - 1) * 12 + 1 && landed <= pick.value * 12;
    else if (pick.kind === "straight") won = landed === pick.value;

    const payout = won ? Math.floor(bet * pick.multiplier) : 0;
    const delta = payout - bet;
    const nextWallet = wallet + delta;
    const txId = makeTxId("WH");

    const lvlOn = await isCasinoLevelingEnabled(plat);
    const wanted = lvlOn
      ? computeCasinoRewardBundle({ tier: "solo", bet, payout, won, isJackpot: won && pick.kind === "straight" })
      : { expWant: 0, rpWant: 0 };
    const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
      wager: bet,
      payout,
      result: won ? "win" : "loss",
      expWant: wanted.expWant,
      rpWant: wanted.rpWant,
      nowMs,
    });

    const ecoHistory = appendHistoryEntry(user.ecoHistory, {
      txId,
      type: won ? "casino_win" : "casino_loss",
      delta,
      note: `Wheel (${pick.label} → ${landed} ${color})`,
      at: nowMs,
    });

    await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory });
    const granted = await grantRewards(plat, uid, { ...user, money: nextWallet }, expAwarded, rpAwarded);

    return {
      ok: true,
      txId,
      bet,
      pick,
      landed,
      color,
      won,
      payout,
      delta,
      wallet: granted.wallet,
      expAwarded: granted.expAwarded,
      rpAwarded: granted.rpAwarded,
    };
  });
}

/* =========================================================================
 *  3. BACCARAT (Authentic Punto Banco 3rd-Card Rules)
 * ========================================================================= */

const BACC_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function drawRandomCard() {
  const rank = BACC_RANKS[secureInt(0, BACC_RANKS.length - 1)];
  const suit = CARD_SUITS[secureInt(0, CARD_SUITS.length - 1)];
  return { rank, suit };
}

function baccaratCardVal(card) {
  if (card.rank === "A") return 1;
  if (["10", "J", "Q", "K"].includes(card.rank)) return 0;
  return Number(card.rank) || 0;
}

function baccaratScore(cards) {
  return cards.reduce((s, c) => s + baccaratCardVal(c), 0) % 10;
}

export function normalizeBaccaratSide(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (["p", "player"].includes(s)) return "player";
  if (["b", "bank", "banker"].includes(s)) return "banker";
  if (["t", "tie", "draw"].includes(s)) return "tie";
  return null;
}

export async function playBaccarat(platform, userId, rawBet, rawSide, { nowMs = Date.now() } = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  const side = normalizeBaccaratSide(rawSide);
  if (!side) {
    return { ok: false, reason: "Pick `player` (1.95x), `banker` (1.92x), or `tie` (9x)." };
  }

  return withUserLock(plat, uid, async () => {
    const user = await loadEconomyUser(plat, uid);
    const wallet = getWallet(user);
    const check = validateCasinoBet(rawBet, wallet, { maxBet: CASINO_RULES.MAX_SOLO_BET });
    if (!check.ok) return { ok: false, reason: check.reason };

    const bet = check.bet;
    const playerCards = [drawRandomCard(), drawRandomCard()];
    const bankerCards = [drawRandomCard(), drawRandomCard()];
    let pVal = baccaratScore(playerCards);
    let bVal = baccaratScore(bankerCards);

    // Authentic Punto Banco third-card drawing rules
    if (pVal < 8 && bVal < 8) {
      let playerThirdVal = null;
      if (pVal <= 5) {
        const c3 = drawRandomCard();
        playerCards.push(c3);
        playerThirdVal = baccaratCardVal(c3);
        pVal = baccaratScore(playerCards);
      }
      if (playerThirdVal === null) {
        if (bVal <= 5) {
          bankerCards.push(drawRandomCard());
          bVal = baccaratScore(bankerCards);
        }
      } else {
        const bankerDraws =
          bVal <= 2 ||
          (bVal === 3 && playerThirdVal !== 8) ||
          (bVal === 4 && playerThirdVal >= 2 && playerThirdVal <= 7) ||
          (bVal === 5 && playerThirdVal >= 4 && playerThirdVal <= 7) ||
          (bVal === 6 && (playerThirdVal === 6 || playerThirdVal === 7));
        if (bankerDraws) {
          bankerCards.push(drawRandomCard());
          bVal = baccaratScore(bankerCards);
        }
      }
    }

    const winner = pVal > bVal ? "player" : bVal > pVal ? "banker" : "tie";
    let result = "loss";
    let payout = 0;

    if (winner === side) {
      result = "win";
      const mult =
        side === "player"
          ? PACK_RULES.BACCARAT_PLAYER_MULT
          : side === "banker"
            ? PACK_RULES.BACCARAT_BANKER_MULT
            : PACK_RULES.BACCARAT_TIE_MULT;
      payout = Math.floor(bet * mult);
    } else if (winner === "tie" && side !== "tie") {
      result = "push";
      payout = bet;
    }

    const delta = payout - bet;
    const nextWallet = wallet + delta;
    const txId = makeTxId("BC");

    const lvlOn = await isCasinoLevelingEnabled(plat);
    const wanted = lvlOn
      ? computeCasinoRewardBundle({ tier: "table", bet, payout, won: result === "win", isJackpot: result === "win" && side === "tie" })
      : { expWant: 0, rpWant: 0 };
    const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
      wager: bet,
      payout,
      result,
      expWant: wanted.expWant,
      rpWant: wanted.rpWant,
      nowMs,
    });

    const ecoHistory = appendHistoryEntry(user.ecoHistory, {
      txId,
      type: result === "win" ? "casino_win" : result === "push" ? "casino_push" : "casino_loss",
      delta,
      note: `Baccarat (${side} → P:${pVal} B:${bVal})`,
      at: nowMs,
    });

    await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory });
    const granted = await grantRewards(plat, uid, { ...user, money: nextWallet }, expAwarded, rpAwarded);

    return {
      ok: true,
      txId,
      bet,
      side,
      winner,
      result,
      playerCards,
      bankerCards,
      pVal,
      bVal,
      payout,
      delta,
      wallet: granted.wallet,
      expAwarded: granted.expAwarded,
      rpAwarded: granted.rpAwarded,
    };
  });
}

/* =========================================================================
 *  4. STATEFUL HIGH-LOW (Zero-Exploit Dynamic Odds, 15m Timeout + Canvas)
 * ========================================================================= */

const HL_RANKS = [
  { rank: "2", val: 2 }, { rank: "3", val: 3 }, { rank: "4", val: 4 }, { rank: "5", val: 5 },
  { rank: "6", val: 6 }, { rank: "7", val: 7 }, { rank: "8", val: 8 }, { rank: "9", val: 9 },
  { rank: "10", val: 10 }, { rank: "J", val: 11 }, { rank: "Q", val: 12 }, { rank: "K", val: 13 },
  { rank: "A", val: 14 },
];

function drawHlCard() {
  const r = HL_RANKS[secureInt(0, HL_RANKS.length - 1)];
  const suit = CARD_SUITS[secureInt(0, CARD_SUITS.length - 1)];
  return { rank: r.rank, val: r.val, suit };
}

export function getHighLowOdds(cardVal) {
  const v = Math.max(2, Math.min(14, Number(cardVal) || 7));
  if (v === 2) return { hiMult: 1.04, loMult: 0, tieLosesOnExtreme: true };
  if (v === 14) return { hiMult: 0, loMult: 1.04, tieLosesOnExtreme: true };
  const hiW = 14 - v;
  const loW = v - 2;
  return {
    hiMult: Math.floor((11.52 / hiW) * 100) / 100,
    loMult: Math.floor((11.52 / loW) * 100) / 100,
    tieLosesOnExtreme: false,
  };
}

export async function startHighLow({ platform, userId, userJid = "", userName = "", chatId = "", rawBet, nowMs = Date.now() }) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);

  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      const existing = state.highlow[uid];
      if (existing && existing.status === "ACTIVE") {
        if (existing.expiresAt <= nowMs) {
          const settled = await _settleHighLowTimeoutInternal(plat, state, uid, { nowMs, afterRestart: false });
          return {
            ok: false,
            reason: `Your previous High-Low game timed out (${settled?.summary || "settled"}). Run the command again to start a new game.`,
          };
        }
        return {
          ok: true,
          resumed: true,
          session: existing,
          odds: getHighLowOdds(existing.currentCard.val),
        };
      }

      const user = await loadEconomyUser(plat, uid);
      const wallet = getWallet(user);
      const check = validateCasinoBet(rawBet, wallet, { maxBet: CASINO_RULES.MAX_SOLO_BET });
      if (!check.ok) return { ok: false, reason: check.reason };

      const bet = check.bet;
      const card = drawHlCard();
      const session = {
        gameId: makeTxId("HL"),
        platform: plat,
        userId: uid,
        userJid: String(userJid || ""),
        userName: userName || user.name || uid,
        chatId: String(chatId || ""),
        bet,
        currentCard: card,
        prevCard: null,
        streak: 0,
        multiplier: 1.0,
        status: "ACTIVE",
        startedAt: nowMs,
        updatedAt: nowMs,
        expiresAt: nowMs + PACK_RULES.HIGHLOW_TIMEOUT_MS,
      };

      await saveEconomyUser(plat, uid, { money: wallet - bet });
      state.highlow[uid] = session;
      await savePackState(plat, state);
      schedulePackTimer(pTimerKey(plat, "hl", uid), PACK_RULES.HIGHLOW_TIMEOUT_MS, () =>
        settleHighLowTimeout(plat, uid),
      );

      return {
        ok: true,
        resumed: false,
        session,
        wallet: wallet - bet,
        odds: getHighLowOdds(card.val),
      };
    }),
  );
}

export async function highLowAction(platform, userId, action, { nowMs = Date.now() } = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  const act = String(action || "").trim().toLowerCase();
  const mapped = ["hi", "high", "higher", "up"].includes(act)
    ? "higher"
    : ["lo", "low", "lower", "down"].includes(act)
      ? "lower"
      : ["cashout", "cash", "take", "stop"].includes(act)
        ? "cashout"
        : null;

  if (!mapped) return { ok: false, reason: "Use `higher`, `lower`, or `cashout`." };

  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      const s = state.highlow[uid];
      if (!s || s.status !== "ACTIVE") {
        return { ok: false, reason: "You don't have an active High-Low game." };
      }

      const user = await loadEconomyUser(plat, uid);
      const wallet = getWallet(user);

      if (mapped === "cashout") {
        if (s.streak < 1) {
          return { ok: false, reason: "Win at least 1 guess before cashing out!" };
        }
        clearPackTimer(pTimerKey(plat, "hl", uid));
        const payout = Math.floor(s.bet * s.multiplier);
        const delta = payout - s.bet;
        const nextWallet = wallet + payout;
        const lvlOn = await isCasinoLevelingEnabled(plat);
        const wanted = lvlOn
          ? computeCasinoRewardBundle({ tier: "table", bet: s.bet, payout, won: true, streak: s.streak })
          : { expWant: 0, rpWant: 0 };
        const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
          wager: s.bet,
          payout,
          result: "win",
          expWant: wanted.expWant,
          rpWant: wanted.rpWant,
          nowMs,
        });
        const ecoHistory = appendHistoryEntry(user.ecoHistory, {
          txId: s.gameId,
          type: "casino_win",
          delta,
          note: `High-Low Cashout (${s.streak} streak, ${s.multiplier.toFixed(2)}x)`,
          at: nowMs,
        });
        delete state.highlow[uid];
        await savePackState(plat, state);
        await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory });
        const granted = await grantRewards(plat, uid, { ...user, money: nextWallet }, expAwarded, rpAwarded);
        return {
          ok: true,
          settled: true,
          outcome: "cashout",
          session: { ...s, status: "CASHED_OUT", payout, delta },
          wallet: granted.wallet,
          expAwarded: granted.expAwarded,
          rpAwarded: granted.rpAwarded,
        };
      }

      const odds = getHighLowOdds(s.currentCard.val);
      const stepMult = mapped === "higher" ? odds.hiMult : odds.loMult;
      if (!stepMult || stepMult <= 0) {
        return {
          ok: false,
          reason:
            mapped === "higher"
              ? "Ace is already the highest card — pick `lower` or `cashout`!"
              : "2 is already the lowest card — pick `higher` or `cashout`!",
        };
      }

      const nextCard = drawHlCard();
      const prevCard = s.currentCard;
      const isTie = nextCard.val === prevCard.val;
      const guessedRight =
        (mapped === "higher" && nextCard.val > prevCard.val) ||
        (mapped === "lower" && nextCard.val < prevCard.val);

      // Tie on non-extreme ranks (3..K) is a push (keep streak & redraw); tie on 2/A loses (prevents >100% RTP exploit)
      if (isTie && !odds.tieLosesOnExtreme) {
        s.prevCard = prevCard;
        s.currentCard = nextCard;
        s.updatedAt = nowMs;
        s.expiresAt = nowMs + PACK_RULES.HIGHLOW_TIMEOUT_MS;
        state.highlow[uid] = s;
        await savePackState(plat, state);
        schedulePackTimer(pTimerKey(plat, "hl", uid), PACK_RULES.HIGHLOW_TIMEOUT_MS, () =>
          settleHighLowTimeout(plat, uid),
        );
        return {
          ok: true,
          settled: false,
          tied: true,
          session: s,
          wallet,
          odds: getHighLowOdds(nextCard.val),
        };
      }

      if (!guessedRight) {
        clearPackTimer(pTimerKey(plat, "hl", uid));
        const { stats } = updateSharedCasinoStats(user.casinoStats, {
          wager: s.bet,
          payout: 0,
          result: "loss",
          nowMs,
        });
        const ecoHistory = appendHistoryEntry(user.ecoHistory, {
          txId: s.gameId,
          type: "casino_loss",
          delta: -s.bet,
          note: `High-Low Bust (${prevCard.rank} → ${nextCard.rank})`,
          at: nowMs,
        });
        delete state.highlow[uid];
        await savePackState(plat, state);
        await saveEconomyUser(plat, uid, { casinoStats: stats, ecoHistory });
        return {
          ok: true,
          settled: true,
          outcome: "bust",
          session: { ...s, prevCard, currentCard: nextCard, status: "BUST", payout: 0, delta: -s.bet },
          wallet,
          expAwarded: 0,
          rpAwarded: 0,
        };
      }

      // Won guess! Stack multiplier up to 25x cap (auto-cashout on max cap!)
      s.prevCard = prevCard;
      s.currentCard = nextCard;
      s.streak += 1;
      s.multiplier = Math.min(PACK_RULES.HIGHLOW_MAX_MULTIPLIER, Math.round(s.multiplier * stepMult * 100) / 100);
      s.updatedAt = nowMs;
      s.expiresAt = nowMs + PACK_RULES.HIGHLOW_TIMEOUT_MS;

      if (s.multiplier >= PACK_RULES.HIGHLOW_MAX_MULTIPLIER) {
        clearPackTimer(pTimerKey(plat, "hl", uid));
        const payout = Math.floor(s.bet * s.multiplier);
        const delta = payout - s.bet;
        const nextWallet = wallet + payout;
        const lvlOn = await isCasinoLevelingEnabled(plat);
        const wanted = lvlOn
          ? computeCasinoRewardBundle({ tier: "table", bet: s.bet, payout, won: true, isJackpot: true, streak: s.streak })
          : { expWant: 0, rpWant: 0 };
        const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
          wager: s.bet,
          payout,
          result: "win",
          expWant: wanted.expWant,
          rpWant: wanted.rpWant,
          nowMs,
        });
        const ecoHistory = appendHistoryEntry(user.ecoHistory, {
          txId: s.gameId,
          type: "casino_win",
          delta,
          note: `High-Low MAX CAP (${s.multiplier.toFixed(2)}x!)`,
          at: nowMs,
        });
        delete state.highlow[uid];
        await savePackState(plat, state);
        await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory });
        const granted = await grantRewards(plat, uid, { ...user, money: nextWallet }, expAwarded, rpAwarded);
        return {
          ok: true,
          settled: true,
          outcome: "max_cap",
          session: { ...s, status: "MAX_CAP", payout, delta },
          wallet: granted.wallet,
          expAwarded: granted.expAwarded,
          rpAwarded: granted.rpAwarded,
        };
      }

      state.highlow[uid] = s;
      await savePackState(plat, state);
      schedulePackTimer(pTimerKey(plat, "hl", uid), PACK_RULES.HIGHLOW_TIMEOUT_MS, () =>
        settleHighLowTimeout(plat, uid),
      );
      return {
        ok: true,
        settled: false,
        tied: false,
        session: s,
        wallet,
        odds: getHighLowOdds(nextCard.val),
      };
    }),
  );
}

async function _settleHighLowTimeoutInternal(plat, state, uid, { nowMs = Date.now(), afterRestart = false, skipNotify = false } = {}) {
  const s = state.highlow[uid];
  if (!s || s.status !== "ACTIVE") return null;
  clearPackTimer(pTimerKey(plat, "hl", uid));

  const user = await loadEconomyUser(plat, uid);
  const wallet = getWallet(user);
  const isOutage = afterRestart || nowMs - s.expiresAt > 2 * 60_000;

  let payout = 0;
  let summary = "";
  if (s.streak < 1) {
    payout = s.bet;
    summary = `High-Low (${s.gameId}) expired with 0 guesses — ${formatCash(payout)} refunded.`;
  } else {
    const gross = Math.floor(s.bet * s.multiplier);
    payout = isOutage ? gross : Math.floor(gross * (1 - PACK_RULES.HIGHLOW_AFK_FEE_RATE));
    summary = isOutage
      ? `High-Low (${s.gameId}) auto-cashed out after restart (${s.multiplier.toFixed(2)}x): ${formatCash(payout)} credited.`
      : `High-Low (${s.gameId}) auto-cashed out on 15m timeout (${s.multiplier.toFixed(2)}x, -10% AFK fee): ${formatCash(payout)} credited.`;
  }

  const nextWallet = wallet + payout;
  const ecoHistory = appendHistoryEntry(user.ecoHistory, {
    txId: s.gameId,
    type: s.streak < 1 ? "casino_refund" : "casino_win",
    delta: payout - s.bet,
    note: summary,
    at: nowMs,
  });
  const casinoNotices = appendPendingNotice(user.casinoNotices, `🃏 ${summary}`);
  delete state.highlow[uid];
  await savePackState(plat, state);
  await saveEconomyUser(plat, uid, { money: nextWallet, ecoHistory, casinoNotices });

  if (!skipNotify) {
    const t = packTransports.get(plat);
    if (t?.onNotice && s.chatId) {
      void Promise.resolve(t.onNotice({ chatId: s.chatId, userId: uid, userJid: s.userJid, userName: s.userName, title: "HIGH-LOW SETTLED", summary })).catch(() => {});
    }
  }
  return { ...s, payout, wallet: nextWallet, summary };
}

export async function settleHighLowTimeout(platform, userId, opts = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      return _settleHighLowTimeoutInternal(plat, state, uid, opts);
    }),
  );
}

/* =========================================================================
 *  5. STATEFUL CUPS (3-Shell Gem Hunt — 2.85x, 5m Auto-Pick Timeout)
 * ========================================================================= */

export async function startCups({ platform, userId, userJid = "", userName = "", chatId = "", rawBet, instantPick = null, nowMs = Date.now() }) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);

  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      const existing = state.cups[uid];
      if (existing && existing.status === "ACTIVE") {
        if (existing.expiresAt <= nowMs) {
          await _settleCupsTimeoutInternal(plat, state, uid, { nowMs, afterRestart: false });
        } else if (!instantPick) {
          return { ok: true, settled: false, resumed: true, session: existing };
        }
      }

      const user = await loadEconomyUser(plat, uid);
      const wallet = getWallet(user);
      const check = validateCasinoBet(rawBet, wallet, { maxBet: CASINO_RULES.MAX_SOLO_BET });
      if (!check.ok) return { ok: false, reason: check.reason };

      const bet = check.bet;
      const winningCup = secureInt(1, 3);
      const gameId = makeTxId("CP");

      // Optional instant 1-step play (`/cups 500 2`)
      const directCup = Number(instantPick);
      if ([1, 2, 3].includes(directCup)) {
        const won = directCup === winningCup;
        const payout = won ? Math.floor(bet * PACK_RULES.CUPS_MULTIPLIER) : 0;
        const delta = payout - bet;
        const nextWallet = wallet + delta;
        const lvlOn = await isCasinoLevelingEnabled(plat);
        const wanted = lvlOn
          ? computeCasinoRewardBundle({ tier: "solo", bet, payout, won })
          : { expWant: 0, rpWant: 0 };
        const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
          wager: bet,
          payout,
          result: won ? "win" : "loss",
          expWant: wanted.expWant,
          rpWant: wanted.rpWant,
          nowMs,
        });
        const ecoHistory = appendHistoryEntry(user.ecoHistory, {
          txId: gameId,
          type: won ? "casino_win" : "casino_loss",
          delta,
          note: `Cups (Picked #${directCup}, Gem under #${winningCup})`,
          at: nowMs,
        });
        await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory });
        const granted = await grantRewards(plat, uid, { ...user, money: nextWallet }, expAwarded, rpAwarded);
        return {
          ok: true,
          settled: true,
          gameId,
          bet,
          picked: directCup,
          winningCup,
          won,
          payout,
          delta,
          wallet: granted.wallet,
          expAwarded: granted.expAwarded,
          rpAwarded: granted.rpAwarded,
        };
      }

      const session = {
        gameId,
        platform: plat,
        userId: uid,
        userJid: String(userJid || ""),
        userName: userName || user.name || uid,
        chatId: String(chatId || ""),
        bet,
        winningCup,
        status: "ACTIVE",
        startedAt: nowMs,
        expiresAt: nowMs + PACK_RULES.CUPS_TIMEOUT_MS,
      };
      await saveEconomyUser(plat, uid, { money: wallet - bet });
      state.cups[uid] = session;
      await savePackState(plat, state);
      schedulePackTimer(pTimerKey(plat, "cp", uid), PACK_RULES.CUPS_TIMEOUT_MS, () =>
        settleCupsTimeout(plat, uid),
      );

      return { ok: true, settled: false, resumed: false, session, wallet: wallet - bet };
    }),
  );
}

export async function pickCup(platform, userId, cupNum, { nowMs = Date.now() } = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  const picked = Number(cupNum);
  if (![1, 2, 3].includes(picked)) return { ok: false, reason: "Pick cup `1`, `2`, or `3`." };

  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      const s = state.cups[uid];
      if (!s || s.status !== "ACTIVE") return { ok: false, reason: "You don't have an active Cups game." };

      clearPackTimer(pTimerKey(plat, "cp", uid));
      const user = await loadEconomyUser(plat, uid);
      const wallet = getWallet(user);
      const won = picked === s.winningCup;
      const payout = won ? Math.floor(s.bet * PACK_RULES.CUPS_MULTIPLIER) : 0;
      const delta = payout - s.bet;
      const nextWallet = wallet + payout;

      const lvlOn = await isCasinoLevelingEnabled(plat);
      const wanted = lvlOn
        ? computeCasinoRewardBundle({ tier: "solo", bet: s.bet, payout, won })
        : { expWant: 0, rpWant: 0 };
      const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
        wager: s.bet,
        payout,
        result: won ? "win" : "loss",
        expWant: wanted.expWant,
        rpWant: wanted.rpWant,
        nowMs,
      });
      const ecoHistory = appendHistoryEntry(user.ecoHistory, {
        txId: s.gameId,
        type: won ? "casino_win" : "casino_loss",
        delta,
        note: `Cups (Picked #${picked}, Gem under #${s.winningCup})`,
        at: nowMs,
      });

      delete state.cups[uid];
      await savePackState(plat, state);
      await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory });
      const granted = await grantRewards(plat, uid, { ...user, money: nextWallet }, expAwarded, rpAwarded);

      return {
        ok: true,
        settled: true,
        gameId: s.gameId,
        bet: s.bet,
        picked,
        winningCup: s.winningCup,
        won,
        payout,
        delta,
        wallet: granted.wallet,
        expAwarded: granted.expAwarded,
        rpAwarded: granted.rpAwarded,
      };
    }),
  );
}

async function _settleCupsTimeoutInternal(plat, state, uid, { nowMs = Date.now(), skipNotify = false } = {}) {
  const s = state.cups[uid];
  if (!s || s.status !== "ACTIVE") return null;
  clearPackTimer(pTimerKey(plat, "cp", uid));

  const picked = secureInt(1, 3);
  const won = picked === s.winningCup;
  const payout = won ? Math.floor(s.bet * PACK_RULES.CUPS_MULTIPLIER) : 0;
  const delta = payout - s.bet;

  const user = await loadEconomyUser(plat, uid);
  const nextWallet = getWallet(user) + payout;
  const summary = won
    ? `Cups (${s.gameId}) auto-picked Cup #${picked} and WON ${formatCash(payout)}!`
    : `Cups (${s.gameId}) auto-picked Cup #${picked} (gem was under #${s.winningCup}).`;

  const { stats } = updateSharedCasinoStats(user.casinoStats, {
    wager: s.bet,
    payout,
    result: won ? "win" : "loss",
    nowMs,
  });
  const ecoHistory = appendHistoryEntry(user.ecoHistory, {
    txId: s.gameId,
    type: won ? "casino_win" : "casino_loss",
    delta,
    note: summary,
    at: nowMs,
  });
  const casinoNotices = appendPendingNotice(user.casinoNotices, `🥤 ${summary}`);
  delete state.cups[uid];
  await savePackState(plat, state);
  await saveEconomyUser(plat, uid, { money: nextWallet, casinoStats: stats, ecoHistory, casinoNotices });

  if (!skipNotify) {
    const t = packTransports.get(plat);
    if (t?.onNotice && s.chatId) {
      void Promise.resolve(t.onNotice({ chatId: s.chatId, userId: uid, userJid: s.userJid, userName: s.userName, title: "CUPS AUTO-PICKED", summary })).catch(() => {});
    }
  }
  return { ...s, picked, won, payout, summary };
}

export async function settleCupsTimeout(platform, userId, opts = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      return _settleCupsTimeoutInternal(plat, state, uid, opts);
    }),
  );
}

/* =========================================================================
 *  6. STATEFUL SCRATCH TICKETS (Bronze / Silver / Gold — Cash + Rare Boxes)
 * ========================================================================= */

const SCRATCH_FILLERS = ["🍒", "🍋", "🍇", "🔔", "⭐", "🎲", "🍀", "💰", "💎", "👑"];

function buildScratchGrid(outcome) {
  const cells = [];
  if (outcome.mult > 0) {
    // Place exactly 3 matching winning symbols + 6 non-triplicating filler symbols
    for (let i = 0; i < 3; i++) cells.push(outcome.symbol);
    const others = SCRATCH_FILLERS.filter((sym) => sym !== outcome.symbol);
    const usedCounts = new Map();
    while (cells.length < 9) {
      const sym = others[secureInt(0, others.length - 1)];
      const cnt = usedCounts.get(sym) || 0;
      if (cnt >= 2) continue;
      usedCounts.set(sym, cnt + 1);
      cells.push(sym);
    }
  } else {
    // Guaranteed no 3-of-a-kind
    const usedCounts = new Map();
    while (cells.length < 9) {
      const sym = SCRATCH_FILLERS[secureInt(0, SCRATCH_FILLERS.length - 1)];
      const cnt = usedCounts.get(sym) || 0;
      if (cnt >= 2) continue;
      usedCounts.set(sym, cnt + 1);
      cells.push(sym);
    }
  }
  for (let i = cells.length - 1; i > 0; i--) {
    const j = secureInt(0, i);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells;
}

export function normalizeScratchTier(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (["bronze", "b", "1"].includes(s)) return SCRATCH_TIERS.bronze;
  if (["silver", "s", "2"].includes(s)) return SCRATCH_TIERS.silver;
  if (["gold", "g", "3"].includes(s)) return SCRATCH_TIERS.gold;
  return null;
}

async function applyScratchPayout(plat, uid, user, ticket, nowMs) {
  const wallet = getWallet(user);
  const payout = Math.floor(ticket.cost * ticket.outcome.mult);
  const delta = payout - ticket.cost;
  const nextWallet = wallet + payout;
  const won = payout > 0;
  const boxId = ticket.outcome.boxId;
  const boxMeta = boxId ? SHOP_BOXES[boxId] : null;

  const lvlOn = await isCasinoLevelingEnabled(plat);
  const wanted = lvlOn
    ? computeCasinoRewardBundle({ tier: "solo", bet: ticket.cost, payout, won, isJackpot: ticket.outcome.id === "mega" })
    : { expWant: 0, rpWant: 0 };
  const { stats, expAwarded, rpAwarded } = updateSharedCasinoStats(user.casinoStats, {
    wager: ticket.cost,
    payout,
    result: won ? "win" : "loss",
    expWant: wanted.expWant,
    rpWant: wanted.rpWant,
    nowMs,
  });

  const ecoHistory = appendHistoryEntry(user.ecoHistory, {
    txId: ticket.gameId,
    type: won ? "casino_win" : "casino_loss",
    delta,
    note: `Scratch ${ticket.tierLabel} (${ticket.outcome.label}${boxMeta ? ` + ${boxMeta.name}` : ""})`,
    at: nowMs,
  });

  const patch = { money: nextWallet, casinoStats: stats, ecoHistory };
  if (boxId) {
    patch[boxId] = Math.max(0, Math.floor(Number(user[boxId]) || 0)) + 1;
  }
  await saveEconomyUser(plat, uid, patch);
  const granted = await grantRewards(plat, uid, { ...user, ...patch }, expAwarded, rpAwarded);

  return { payout, delta, won, boxMeta, wallet: granted.wallet, expAwarded: granted.expAwarded, rpAwarded: granted.rpAwarded };
}

export async function buyScratchTicket({ platform, userId, userJid = "", userName = "", chatId = "", rawTier = "bronze", instant = false, nowMs = Date.now() }) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  const tier = normalizeScratchTier(rawTier);
  if (!tier) {
    return { ok: false, reason: "Choose `bronze` ($500), `silver` ($2,500), or `gold` ($10,000)." };
  }

  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      const existing = state.scratch[uid];
      if (existing && existing.status === "ACTIVE") {
        if (existing.expiresAt <= nowMs) {
          await _settleScratchTimeoutInternal(plat, state, uid, { nowMs });
        } else if (!instant) {
          return { ok: true, settled: false, resumed: true, ticket: existing };
        }
      }

      const user = await loadEconomyUser(plat, uid);
      const wallet = getWallet(user);
      if (wallet < tier.cost) {
        return { ok: false, reason: `You need ${formatCash(tier.cost)} in your wallet for a ${tier.label} (current: ${formatCash(wallet)}).` };
      }

      const outcome = pickWeighted(tier.outcomes);
      const grid = buildScratchGrid(outcome);
      const ticket = {
        gameId: makeTxId("SC"),
        platform: plat,
        userId: uid,
        userJid: String(userJid || ""),
        userName: userName || user.name || uid,
        chatId: String(chatId || ""),
        tierId: tier.id,
        tierLabel: tier.label,
        tierEmoji: tier.emoji,
        cost: tier.cost,
        outcome,
        grid,
        status: "ACTIVE",
        startedAt: nowMs,
        expiresAt: nowMs + PACK_RULES.SCRATCH_TIMEOUT_MS,
      };

      const afterBuyUser = { ...user, money: wallet - tier.cost };
      await saveEconomyUser(plat, uid, { money: afterBuyUser.money });

      if (instant) {
        const res = await applyScratchPayout(plat, uid, afterBuyUser, ticket, nowMs);
        return { ok: true, settled: true, ticket: { ...ticket, status: "REVEALED" }, ...res };
      }

      state.scratch[uid] = ticket;
      await savePackState(plat, state);
      schedulePackTimer(pTimerKey(plat, "sc", uid), PACK_RULES.SCRATCH_TIMEOUT_MS, () =>
        settleScratchTimeout(plat, uid),
      );
      return { ok: true, settled: false, resumed: false, ticket, wallet: afterBuyUser.money };
    }),
  );
}

export async function revealScratchTicket(platform, userId, { nowMs = Date.now() } = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);

  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      const ticket = state.scratch[uid];
      if (!ticket || ticket.status !== "ACTIVE") {
        return { ok: false, reason: "You don't have an unscratched ticket." };
      }
      clearPackTimer(pTimerKey(plat, "sc", uid));
      const user = await loadEconomyUser(plat, uid);
      const res = await applyScratchPayout(plat, uid, user, ticket, nowMs);
      delete state.scratch[uid];
      await savePackState(plat, state);
      return { ok: true, settled: true, ticket: { ...ticket, status: "REVEALED" }, ...res };
    }),
  );
}

async function _settleScratchTimeoutInternal(plat, state, uid, { nowMs = Date.now(), skipNotify = false } = {}) {
  const ticket = state.scratch[uid];
  if (!ticket || ticket.status !== "ACTIVE") return null;
  clearPackTimer(pTimerKey(plat, "sc", uid));

  const user = await loadEconomyUser(plat, uid);
  const res = await applyScratchPayout(plat, uid, user, ticket, nowMs);
  const summary = res.won
    ? `${ticket.tierLabel} (${ticket.gameId}) auto-scratched: ${ticket.outcome.label} (${formatCash(res.payout)}${res.boxMeta ? ` + 1× ${res.boxMeta.name}` : ""})!`
    : `${ticket.tierLabel} (${ticket.gameId}) auto-scratched: No Match.`;

  const updatedUser = await loadEconomyUser(plat, uid);
  await saveEconomyUser(plat, uid, {
    casinoNotices: appendPendingNotice(updatedUser.casinoNotices, `🎟️ ${summary}`),
  });
  delete state.scratch[uid];
  await savePackState(plat, state);

  if (!skipNotify) {
    const t = packTransports.get(plat);
    if (t?.onNotice && ticket.chatId) {
      void Promise.resolve(t.onNotice({ chatId: ticket.chatId, userId: uid, userJid: ticket.userJid, userName: ticket.userName, title: "SCRATCH TICKET REVEALED", summary })).catch(() => {});
    }
  }
  return { ...ticket, ...res, summary };
}

export async function settleScratchTimeout(platform, userId, opts = {}) {
  const plat = normalizePlatform(platform);
  const uid = cleanUserId(userId);
  return withPackLock(plat, () =>
    withUserLock(plat, uid, async () => {
      const state = await loadPackState(plat);
      return _settleScratchTimeoutInternal(plat, state, uid, opts);
    }),
  );
}

/* =========================================================================
 *  7. BOOT & LAZY RECONCILIATION FOR ALL EXTERNAL PACK SESSIONS
 * ========================================================================= */

const reconciledPlatforms = new Set();

export async function reconcileCasinoPack(platform, { nowMs = Date.now(), skipNotify = false, force = false } = {}) {
  const plat = normalizePlatform(platform);
  if (!force && reconciledPlatforms.has(plat)) return { resumed: 0, settled: 0 };
  if (!global.db?.get) return { resumed: 0, settled: 0 };

  reconciledPlatforms.add(plat);
  let resumed = 0;
  let settled = 0;

  await withPackLock(plat, async () => {
    const state = await loadPackState(plat);

    for (const [uid, s] of Object.entries({ ...state.highlow })) {
      if (!s || s.status !== "ACTIVE") continue;
      if (s.expiresAt > nowMs) {
        resumed++;
        schedulePackTimer(pTimerKey(plat, "hl", uid), s.expiresAt - nowMs, () => settleHighLowTimeout(plat, uid));
      } else {
        await withUserLock(plat, uid, () => _settleHighLowTimeoutInternal(plat, state, uid, { nowMs, afterRestart: true, skipNotify }));
        settled++;
      }
    }

    for (const [uid, s] of Object.entries({ ...state.cups })) {
      if (!s || s.status !== "ACTIVE") continue;
      if (s.expiresAt > nowMs) {
        resumed++;
        schedulePackTimer(pTimerKey(plat, "cp", uid), s.expiresAt - nowMs, () => settleCupsTimeout(plat, uid));
      } else {
        await withUserLock(plat, uid, () => _settleCupsTimeoutInternal(plat, state, uid, { nowMs, skipNotify }));
        settled++;
      }
    }

    for (const [uid, s] of Object.entries({ ...state.scratch })) {
      if (!s || s.status !== "ACTIVE") continue;
      if (s.expiresAt > nowMs) {
        resumed++;
        schedulePackTimer(pTimerKey(plat, "sc", uid), s.expiresAt - nowMs, () => settleScratchTimeout(plat, uid));
      } else {
        await withUserLock(plat, uid, () => _settleScratchTimeoutInternal(plat, state, uid, { nowMs, skipNotify }));
        settled++;
      }
    }
  });

  return { resumed, settled };
}

/* =========================================================================
 *  8. OOM-SAFE CANVAS THUMBNAILS (High-Low Card & Roulette Wheel)
 * ========================================================================= */

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function getScale(baseW) {
  const mem = detectContainerMemoryMB();
  const forceLow = String(process.env.LOW_MEMORY_MODE || "").toLowerCase() === "true";
  return forceLow || mem.limitMB <= LOW_RAM_MB ? Math.min(1, 900 / baseW) : 1;
}

/**
 * Renders a crisp 1000×540 High-Low Playing Card & Streak Multiplier card.
 */
export async function highlowThumbnail({
  currentCard = { rank: "7", suit: "♠", val: 7 },
  prevCard = null,
  streak = 0,
  multiplier = 1.0,
  bet = 500,
  odds = { hiMult: 1.64, loMult: 2.30 },
  statusText = "HIGHER OR LOWER?",
  statusColor = "#38bdf8",
  delta = null,
} = {}) {
  const W = 1000;
  const H = 540;
  const scale = getScale(W);

  return heavy.run({ name: "canvas_worker", ramMB: 110 }, async () => {
    const canvas = createCanvas(Math.round(W * scale), Math.round(H * scale));
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#091224");
    bg.addColorStop(0.55, "#0f1e3a");
    bg.addColorStop(1, "#070d19");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    roundRect(ctx, 20, 20, W - 40, H - 40, 28);
    ctx.strokeStyle = statusColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Giant Current Playing Card (left)
    const cx = 108;
    const cy = 96;
    const cw = 248;
    const ch = 348;

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cx, cy, cw, ch, 24);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();
    ctx.restore();

    roundRect(ctx, cx, cy, cw, ch, 24);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 4;
    ctx.stroke();

    const isRed = currentCard.suit === "♥" || currentCard.suit === "♦";
    ctx.fillStyle = isRed ? "#dc2626" : "#0f172a";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `900 56px ${FONT_SANS}`;
    ctx.fillText(currentCard.rank, cx + 24, cy + 20);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 120px ${FONT_CLEAN}`;
    ctx.fillText(currentCard.suit, cx + cw / 2, cy + ch / 2 + 12);

    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.font = `900 44px ${FONT_SANS}`;
    ctx.fillText(currentCard.rank, cx + cw - 24, cy + ch - 18);

    // Right info panel
    const rx = 415;
    roundRect(ctx, rx, 76, 330, 48, 24);
    ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
    ctx.fill();
    ctx.strokeStyle = statusColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = statusColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillText(statusText, rx + 165, 100);

    ctx.textAlign = "left";
    ctx.fillStyle = "#f8fafc";
    ctx.font = `900 50px ${FONT_SANS}`;
    ctx.fillText(`STREAK ${streak}  •  ${multiplier.toFixed(2)}x`, rx, 190);

    const pending = Math.floor(bet * multiplier);
    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 24px ${FONT_CLEAN}`;
    const prevTxt = prevCard ? `   •   Prev: ${prevCard.rank}${prevCard.suit}` : "";
    ctx.fillText(`Bet: ${formatCash(bet)}${prevTxt}`, rx, 248);

    // Payout / Net Box
    roundRect(ctx, rx, 286, 515, 96, 20);
    ctx.fillStyle = "rgba(2, 6, 23, 0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 20px ${FONT_CLEAN}`;
    ctx.fillText(delta !== null ? "NET RESULT" : "PENDING CASHOUT", rx + 26, 316);
    ctx.fillStyle = delta !== null ? (delta >= 0 ? "#4ade80" : "#f87171") : "#fde047";
    ctx.font = `900 40px ${FONT_SANS}`;
    ctx.fillText(delta !== null ? formatSignedCash(delta) : formatCash(pending), rx + 26, 358);

    // Odds pills (when active)
    if (delta === null) {
      const hiLabel = odds.hiMult > 0 ? `HIGHER  +${odds.hiMult.toFixed(2)}x` : "HIGHER  N/A";
      const loLabel = odds.loMult > 0 ? `LOWER  +${odds.loMult.toFixed(2)}x` : "LOWER  N/A";
      roundRect(ctx, rx, 404, 248, 56, 16);
      ctx.fillStyle = odds.hiMult > 0 ? "rgba(34, 197, 94, 0.18)" : "rgba(100, 116, 139, 0.15)";
      ctx.fill();
      ctx.strokeStyle = odds.hiMult > 0 ? "#22c55e" : "#475569";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = odds.hiMult > 0 ? "#86efac" : "#64748b";
      ctx.textAlign = "center";
      ctx.font = `700 21px ${FONT_SANS}`;
      ctx.fillText(hiLabel, rx + 124, 433);

      roundRect(ctx, rx + 266, 404, 248, 56, 16);
      ctx.fillStyle = odds.loMult > 0 ? "rgba(239, 68, 68, 0.18)" : "rgba(100, 116, 139, 0.15)";
      ctx.fill();
      ctx.strokeStyle = odds.loMult > 0 ? "#ef4444" : "#475569";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = odds.loMult > 0 ? "#fca5a5" : "#64748b";
      ctx.fillText(loLabel, rx + 390, 433);
    }

    return canvas.toBuffer("image/png");
  });
}

/**
 * Renders a crisp 1000×520 European Roulette Wheel card with pointer & landed pocket badge.
 */
export async function wheelThumbnail({
  landed = 0,
  color = "green",
  pickLabel = "Red",
  won = true,
  bet = 500,
  payout = 990,
} = {}) {
  const W = 1000;
  const H = 520;
  const scale = getScale(W);

  return heavy.run({ name: "canvas_worker", ramMB: 115 }, async () => {
    const canvas = createCanvas(Math.round(W * scale), Math.round(H * scale));
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0b1120");
    bg.addColorStop(0.55, "#151a2e");
    bg.addColorStop(1, "#090d16");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const accent = won ? "#22c55e" : "#ef4444";
    roundRect(ctx, 20, 20, W - 40, H - 40, 28);
    ctx.strokeStyle = won ? "rgba(34, 197, 94, 0.6)" : "rgba(239, 68, 68, 0.5)";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Draw Roulette Wheel on left
    const cx = 272;
    const cy = H / 2 + 8;
    const outerR = 178;
    const innerR = 112;
    const segAngle = (Math.PI * 2) / WHEEL_ORDER.length;
    const landedIdx = Math.max(0, WHEEL_ORDER.indexOf(landed));
    // Rotate so the landed pocket sits directly beneath the top gold pointer (-PI/2)
    const rotOffset = -Math.PI / 2 - landedIdx * segAngle - segAngle / 2;

    // Gold wheel rim
    ctx.beginPath();
    ctx.arc(cx, cy, outerR + 14, 0, Math.PI * 2);
    ctx.fillStyle = "#b45309";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#fde047";
    ctx.stroke();

    for (let i = 0; i < WHEEL_ORDER.length; i++) {
      const n = WHEEL_ORDER[i];
      const a0 = rotOffset + i * segAngle;
      const a1 = a0 + segAngle;
      const pColor = n === 0 ? "#16a34a" : RED_NUMBERS.has(n) ? "#dc2626" : "#111827";

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, outerR, a0, a1);
      ctx.closePath();
      ctx.fillStyle = pColor;
      ctx.fill();
      ctx.strokeStyle = "rgba(254, 240, 138, 0.45)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Inner gold hub showing landed number big and clear
    const pocketFill = color === "green" ? "#16a34a" : color === "red" ? "#dc2626" : "#0f172a";
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fillStyle = pocketFill;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#facc15";
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 84px ${FONT_SANS}`;
    ctx.fillText(String(landed), cx, cy - 8);
    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.fillText(color.toUpperCase(), cx, cy + 56);

    // Top pointer triangle
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR + 6);
    ctx.lineTo(cx - 18, cy - outerR - 26);
    ctx.lineTo(cx + 18, cy - outerR - 26);
    ctx.closePath();
    ctx.fillStyle = "#fde047";
    ctx.fill();

    // Right info panel
    const rx = 505;
    roundRect(ctx, rx, 92, 230, 50, 25);
    ctx.fillStyle = won ? "rgba(34, 197, 94, 0.18)" : "rgba(239, 68, 68, 0.18)";
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.textAlign = "center";
    ctx.font = `700 24px ${FONT_SANS}`;
    ctx.fillText(won ? "WINNER!" : "NO LUCK", rx + 115, 118);

    ctx.textAlign = "left";
    ctx.fillStyle = "#f8fafc";
    ctx.font = `900 52px ${FONT_SANS}`;
    ctx.fillText(`${landed} ${color.toUpperCase()}`, rx, 206);

    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 23px ${FONT_CLEAN}`;
    ctx.fillText(`Pick: ${pickLabel}   •   Bet: ${formatCash(bet)}`, rx, 266);

    const delta = payout - bet;
    roundRect(ctx, rx, 310, 425, 110, 20);
    ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 20px ${FONT_CLEAN}`;
    ctx.fillText(won ? "NET PROFIT" : "NET CHANGE", rx + 26, 344);
    ctx.fillStyle = accent;
    ctx.font = `900 44px ${FONT_SANS}`;
    ctx.fillText(formatSignedCash(delta), rx + 26, 392);

    return canvas.toBuffer("image/png");
  });
}


// Register external Casino Pack stateful games in the global Activity Conflict Registry (§5.13)
registerActivityProvider("casino_pack_highlow", {
  group: "game",
  label: "High-Low streak",
  async check({ platform, userId, nowMs }) {
    if (!global.db?.get) return null;
    const state = await loadPackState(platform);
    const s = state.highlow[cleanUserId(userId)];
    if (!s || s.status !== "ACTIVE" || (s.expiresAt && s.expiresAt <= nowMs)) return null;
    return { active: true, label: `High-Low game (${s.gameId})`, cancelHint: "Finish or cashout with @prefixhl cashout first." };
  },
});

registerActivityProvider("casino_pack_cups", {
  group: "game",
  label: "3-Cup Shell game",
  async check({ platform, userId, nowMs }) {
    if (!global.db?.get) return null;
    const state = await loadPackState(platform);
    const s = state.cups[cleanUserId(userId)];
    if (!s || s.status !== "ACTIVE" || (s.expiresAt && s.expiresAt <= nowMs)) return null;
    return { active: true, label: `3-Cup Shell game (${s.gameId})`, cancelHint: "Pick a cup (1–3) to finish your game first." };
  },
});

registerActivityProvider("casino_pack_scratch", {
  group: "game",
  label: "Scratch Ticket",
  async check({ platform, userId, nowMs }) {
    if (!global.db?.get) return null;
    const state = await loadPackState(platform);
    const s = state.scratch[cleanUserId(userId)];
    if (!s || s.status !== "ACTIVE" || (s.expiresAt && s.expiresAt <= nowMs)) return null;
    return { active: true, label: `unscratched ${s.tierLabel} (${s.gameId})`, cancelHint: "Scratch your ticket first." };
  },
});
