// "for:anya.v3:wa@>=3.4.0"
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "#core/paths.js";
import Cg from "#config";
import { cmd } from "#core/plugins.js";
import { isLevelingEnabled } from "#core/leveling/index.js";
import { checkActivityConflict } from "#core/activity-guard.js";
import { resolveWaJid, dedupeWaMentions } from "#wa/serialize.js";
import { formatCash, formatDurationCompact } from "#core/economy/index.js";
import { formatCardShort, formatSignedCash } from "#core/casino/index.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/casino/casino-pack.core.js",
      path: "plugins/shared/casino/casino-pack.core.js",
      force: true,
    },
  ],
};

let cachedPackCore = { mtimeMs: -1, mod: null };

async function loadPackCore() {
  const corePath = path.join(ROOT, "plugins", "shared", "casino", "casino-pack.core.js");
  const mtimeMs = fs.statSync(corePath).mtimeMs;
  if (!cachedPackCore.mod || cachedPackCore.mtimeMs !== mtimeMs) {
    cachedPackCore = {
      mtimeMs,
      mod: await import(`${pathToFileURL(corePath).href}?t=${Math.trunc(mtimeMs)}`),
    };
  }
  return cachedPackCore.mod;
}

let waTransportReady = false;
async function ensureWaPackReady(sock) {
  const core = await loadPackCore();
  if (!waTransportReady) {
    waTransportReady = true;
    core.registerCasinoPackTransport("WA", {
      async onNotice({ chatId, userId, userJid, title, summary }) {
        const activeSock = sock || global.waBot || global.AnyaBotV3;
        if (!activeSock || !chatId) return;
        const jid = resolveWaJid(userJid, { sock: activeSock, chatId, fallbackId: userId });
        const num = String(jid || userId).split("@")[0];
        await activeSock.sendMessage(chatId, {
          text: `🎰 *${title}*\n\n@${num} — ${summary}`,
          mentions: dedupeWaMentions(jid),
        }).catch(() => {});
      },
    });
  }
  void core.reconcileCasinoPack("WA").catch(() => {});
  return core;
}

function rewardTag(expAwarded, rpAwarded) {
  const parts = [];
  if (expAwarded > 0) parts.push(`+${expAwarded} EXP`);
  if (rpAwarded > 0) parts.push(`+${rpAwarded} RP`);
  return parts.length ? `  _(${parts.join(" • ")})_` : "";
}

function renderScratchGridText(grid) {
  return [
    `${grid[0]}  ${grid[1]}  ${grid[2]}`,
    `${grid[3]}  ${grid[4]}  ${grid[5]}`,
    `${grid[6]}  ${grid[7]}  ${grid[8]}`,
  ].join("\n");
}

async function sendWaHighLow(msg, core, res) {
  const s = res.session;
  const settled = Boolean(res.settled);
  const statusText = settled
    ? res.outcome === "bust"
      ? "BUST!"
      : res.outcome === "max_cap"
        ? "MAX 25x CAP!"
        : "CASHED OUT!"
    : res.tied
      ? "TIE — PUSH!"
      : res.resumed
        ? "RESUMED"
        : "HIGHER OR LOWER?";
  const statusColor = settled
    ? res.outcome === "bust"
      ? "#f87171"
      : "#4ade80"
    : "#38bdf8";

  let caption;
  if (settled) {
    caption =
      `🃏 *HIGH-LOW — ${statusText}*\n\n` +
      `*Card :*  *${formatCardShort(s.currentCard)}*  •  *Streak :*  ${s.streak} _(${s.multiplier.toFixed(2)}x)_\n\n` +
      `*Result :*  \`${formatSignedCash(s.delta)}\`${rewardTag(res.expAwarded, res.rpAwarded)}\n` +
      `💵 *Wallet :*  *${formatCash(res.wallet)}*`;
  } else {
    const opts = [
      ...(res.odds.hiMult > 0 ? [`1️⃣  ⬆️ Higher _(${res.odds.hiMult.toFixed(2)}x)_`] : []),
      ...(res.odds.loMult > 0 ? [`2️⃣  ⬇️ Lower _(${res.odds.loMult.toFixed(2)}x)_`] : []),
      ...(s.streak >= 1 ? [`3️⃣  💰 Cash Out _(${formatCash(Math.floor(s.bet * s.multiplier))})_`] : []),
    ].join("\n");

    caption =
      `🃏 *HIGH-LOW*${res.tied ? "  _(tie — push)_" : res.resumed ? "  _(resumed)_" : ""}\n\n` +
      `*Card :*  *${formatCardShort(s.currentCard)}*  •  *Streak :*  ${s.streak} _(${s.multiplier.toFixed(2)}x)_\n` +
      `*Pending :*  *${formatCash(Math.floor(s.bet * s.multiplier))}*  •  _Timeout: ${formatDurationCompact(s.expiresAt - Date.now())}_\n\n` +
      `_Reply with a number:_\n${opts}\n\n` +
      `> _cpk:hl:${s.gameId}_`;
  }

  try {
    const img = await core.highlowThumbnail({
      currentCard: s.currentCard,
      prevCard: s.prevCard,
      streak: s.streak,
      multiplier: s.multiplier,
      bet: s.bet,
      odds: res.odds || { hiMult: 0, loMult: 0 },
      statusText,
      statusColor,
      delta: settled ? s.delta : null,
    });
    return { executed: true, metadata: await msg.reply({ image: img, caption }) };
  } catch {
    return { executed: true, metadata: await msg.reply(caption) };
  }
}

async function sendWaWheel(msg, core, selfId, rawBet, rawPick) {
  const res = await core.playWheel("WA", selfId, rawBet, rawPick);
  if (!res.ok) return { executed: false, metadata: await msg.reply(`❌ ${res.reason}`) };

  const cIcon = res.color === "green" ? "🟢" : res.color === "red" ? "🔴" : "⚫";
  const caption =
    `🎡 *WHEEL — ${cIcon} ${res.landed} ${res.color.toUpperCase()}*\n\n` +
    `*Pick :*  ${res.pick.label}\n` +
    `*Result :*  ${res.won ? "✅ Won" : "❌ Lost"}  \`${formatSignedCash(res.delta)}\`${rewardTag(res.expAwarded, res.rpAwarded)}\n\n` +
    `💵 *Wallet :*  *${formatCash(res.wallet)}*\n\n` +
    `_Reply with a number:_\n` +
    `1️⃣  Spin Again _(${formatCash(res.bet)} ${rawPick})_\n\n` +
    `> _cpk:wh:${res.bet}:${rawPick}_`;

  try {
    const img = await core.wheelThumbnail({
      landed: res.landed,
      color: res.color,
      pickLabel: res.pick.label,
      won: res.won,
      bet: res.bet,
      payout: res.payout,
    });
    return { executed: true, metadata: await msg.reply({ image: img, caption }) };
  } catch {
    return { executed: true, metadata: await msg.reply(caption) };
  }
}

function formatWaCupsResult(res) {
  const row = [1, 2, 3].map((n) => (n === res.winningCup ? "💎" : "🥤")).join("    ");
  return (
    `🥤 *CUPS — ${res.won ? "FOUND THE GEM!" : "EMPTY CUP"}*\n\n` +
    `${row}\n\n` +
    `*Picked :*  Cup #${res.picked}  •  *Gem :*  Cup #${res.winningCup}\n` +
    `*Result :*  \`${formatSignedCash(res.delta)}\`${rewardTag(res.expAwarded, res.rpAwarded)}\n\n` +
    `💵 *Wallet :*  *${formatCash(res.wallet)}*`
  );
}

function formatWaScratchResult(res) {
  const t = res.ticket;
  const boxLine = res.boxMeta ? `\n🎁 *Bonus Loot :*  +1× ${res.boxMeta.icon} *${res.boxMeta.name}*` : "";
  return (
    `${t.tierEmoji} *${t.tierLabel.toUpperCase()} — ${t.outcome.label}*\n\n` +
    `${renderScratchGridText(t.grid)}\n\n` +
    `*Result :*  \`${formatSignedCash(res.delta)}\`${rewardTag(res.expAwarded, res.rpAwarded)}${boxLine}\n\n` +
    `💵 *Wallet :*  *${formatCash(res.wallet)}*`
  );
}

export default [
  cmd(
    {
      name: "highlow",
      alias: ["hl", "hilo"],
      react: "🃏",
      category: "casino",
      levelingRequired: true,
      usage: "<amount | higher | lower | cashout>",
      desc: "Restart-proof High-Low card streak with dynamic odds, canvas card & 15m auto-cashout.",
      exp: 0,
    },
    async (sock, msg, { args, prefix, command }) => {
      const core = await ensureWaPackReady(sock);
      const selfId = msg.senderLidNum || String(msg.sender).split("@")[0];
      const sub = String(args[0] || "").trim().toLowerCase();

      if (["hi", "high", "higher", "up", "lo", "low", "lower", "down", "cashout", "cash", "take", "stop"].includes(sub)) {
        const res = await core.highLowAction("WA", selfId, sub);
        if (!res.ok) return { executed: false, metadata: await msg.reply(`❌ ${res.reason}`) };
        return sendWaHighLow(msg, core, res);
      }

      if (!sub) {
        return {
          executed: false,
          metadata: await msg.reply(
            `🃏 *Usage :* ${prefix}${command} _*<amount|half|all>*_\n\n> _Example: \`${prefix}${command} 500\` (reply 1: Higher, 2: Lower, 3: Cash Out)_`,
          ),
        };
      }

      const res = await core.startHighLow({
        platform: "WA",
        userId: selfId,
        userJid: msg.sender,
        userName: msg.pushName || selfId,
        chatId: msg.chat,
        rawBet: sub,
      });
      if (!res.ok) return { executed: false, metadata: await msg.reply(`❌ ${res.reason}`) };
      return sendWaHighLow(msg, core, res);
    },
  ),

  cmd(
    {
      name: "dice",
      alias: ["roll"],
      react: "🎲",
      category: "casino",
      levelingRequired: true,
      usage: "<amount> <low|high|7|2-12>",
      desc: "Roll 2d6 — bet Low (2–6), High (8–12), Lucky 7, or exact sum 2–12 (95% RTP).",
      exp: 0,
    },
    async (sock, msg, { args, prefix, command }) => {
      const core = await ensureWaPackReady(sock);
      let rawBet = args[0];
      let rawPick = args[1];
      if (rawBet && core.parseDicePick(rawBet) && rawPick && !core.parseDicePick(rawPick)) {
        [rawBet, rawPick] = [rawPick, rawBet];
      }
      if (!rawBet || !rawPick) {
        return {
          executed: false,
          metadata: await msg.reply(
            `🎲 *Usage :* ${prefix}${command} _*<amount> <low|high|7|2-12>*_\n\n> _Example: \`${prefix}${command} 500 high\`_`,
          ),
        };
      }
      const selfId = msg.senderLidNum || String(msg.sender).split("@")[0];
      const res = await core.playDice("WA", selfId, rawBet, rawPick);
      if (!res.ok) return { executed: false, metadata: await msg.reply(`❌ ${res.reason}`) };

      const text =
        `🎲 *DICE ROLL*\n\n` +
        `${res.faces}   →   *${res.sum}*\n\n` +
        `*Pick :*  ${res.pick.label}  _(${res.pick.multiplier}x)_\n` +
        `*Result :*  ${res.won ? "✅ Won" : "❌ Lost"}  \`${formatSignedCash(res.delta)}\`${rewardTag(res.expAwarded, res.rpAwarded)}\n\n` +
        `💵 *Wallet :*  *${formatCash(res.wallet)}*`;
      return { executed: true, metadata: await msg.reply(text) };
    },
  ),

  cmd(
    {
      name: "wheel",
      alias: ["croulette", "spin"],
      react: "🎡",
      category: "casino",
      levelingRequired: true,
      usage: "<amount> <red|black|green|odd|even|1st|2nd|3rd|0-36>",
      desc: "Spin the European Roulette wheel with a live wheel card (up to 35x).",
      exp: 0,
    },
    async (sock, msg, { args, prefix, command }) => {
      const core = await ensureWaPackReady(sock);
      let rawBet = args[0];
      let rawPick = args[1];
      if (rawBet && core.parseWheelPick(rawBet) && rawPick && !core.parseWheelPick(rawPick)) {
        [rawBet, rawPick] = [rawPick, rawBet];
      }
      if (!rawBet || !rawPick) {
        return {
          executed: false,
          metadata: await msg.reply(
            `🎡 *Usage :* ${prefix}${command} _*<amount> <red|black|green|odd|even|0-36>*_\n\n> _Example: \`${prefix}${command} 500 red\`_`,
          ),
        };
      }
      const selfId = msg.senderLidNum || String(msg.sender).split("@")[0];
      return sendWaWheel(msg, core, selfId, rawBet, rawPick);
    },
  ),

  cmd(
    {
      name: "cups",
      alias: ["shells"],
      react: "🥤",
      category: "casino",
      levelingRequired: true,
      usage: "<amount> [1|2|3]",
      desc: "3-cup shell game — find the hidden gem for 2.85x (5m auto-pick timeout).",
      exp: 0,
    },
    async (sock, msg, { args, prefix, command }) => {
      const core = await ensureWaPackReady(sock);
      const selfId = msg.senderLidNum || String(msg.sender).split("@")[0];
      if (!args[0]) {
        return {
          executed: false,
          metadata: await msg.reply(
            `🥤 *Usage :* ${prefix}${command} _*<amount> [1|2|3]*_\n\n> _Example: \`${prefix}${command} 500\`_`,
          ),
        };
      }
      const res = await core.startCups({
        platform: "WA",
        userId: selfId,
        userJid: msg.sender,
        userName: msg.pushName || selfId,
        chatId: msg.chat,
        rawBet: args[0],
        instantPick: args[1] || null,
      });
      if (!res.ok) return { executed: false, metadata: await msg.reply(`❌ ${res.reason}`) };
      if (res.settled) return { executed: true, metadata: await msg.reply(formatWaCupsResult(res)) };

      const s = res.session;
      return {
        executed: true,
        metadata: await msg.reply(
          `🥤 *3-CUP SHELL GAME*${res.resumed ? "  _(resumed)_" : ""}\n\n` +
            `🥤    🥤    🥤\n\n` +
            `*Bet :*  *${formatCash(s.bet)}*  •  *Payout :*  2.85x\n\n` +
            `_Reply with a cup number:_\n` +
            `1️⃣  Cup 1    2️⃣  Cup 2    3️⃣  Cup 3\n\n` +
            `> _cpk:cp:${s.gameId}_`,
        ),
      };
    },
  ),

  cmd(
    {
      name: "baccarat",
      alias: ["bacc"],
      react: "🎴",
      category: "casino",
      levelingRequired: true,
      usage: "<amount> <player|banker|tie>",
      desc: "Authentic Punto Banco Baccarat (Player 1.95x, Banker 1.92x, Tie 9x).",
      exp: 0,
    },
    async (sock, msg, { args, prefix, command }) => {
      const core = await ensureWaPackReady(sock);
      let rawBet = args[0];
      let rawSide = args[1];
      if (rawBet && core.normalizeBaccaratSide(rawBet) && rawSide) {
        [rawBet, rawSide] = [rawSide, rawBet];
      }
      if (!rawBet || !rawSide) {
        return {
          executed: false,
          metadata: await msg.reply(
            `🎴 *Usage :* ${prefix}${command} _*<amount> <player|banker|tie>*_\n\n> _Example: \`${prefix}${command} 1000 banker\`_`,
          ),
        };
      }
      const selfId = msg.senderLidNum || String(msg.sender).split("@")[0];
      const res = await core.playBaccarat("WA", selfId, rawBet, rawSide);
      if (!res.ok) return { executed: false, metadata: await msg.reply(`❌ ${res.reason}`) };

      const pHand = res.playerCards.map(formatCardShort).join("  ");
      const bHand = res.bankerCards.map(formatCardShort).join("  ");
      const badge = res.result === "win" ? "✅ Won" : res.result === "push" ? "🤝 Push" : "❌ Lost";
      const text =
        `🎴 *BACCARAT — ${res.winner.toUpperCase()} WINS*\n\n` +
        `*Player :*  ${pHand}  *(${res.pVal})*\n` +
        `*Banker :*  ${bHand}  *(${res.bVal})*\n\n` +
        `*Your Bet :*  ${res.side.toUpperCase()} — ${badge}  \`${formatSignedCash(res.delta)}\`${rewardTag(res.expAwarded, res.rpAwarded)}\n` +
        `💵 *Wallet :*  *${formatCash(res.wallet)}*`;
      return { executed: true, metadata: await msg.reply(text) };
    },
  ),

  cmd(
    {
      name: "scratch",
      alias: ["scratchcard"],
      react: "🎟️",
      category: "casino",
      levelingRequired: true,
      usage: "<bronze|silver|gold> [--fast]",
      desc: "Buy a Bronze ($500), Silver ($2,500), or Gold ($10,000) scratch ticket for Cash & Mystery Boxes.",
      exp: 0,
    },
    async (sock, msg, { args, prefix, command }) => {
      const core = await ensureWaPackReady(sock);
      const selfId = msg.senderLidNum || String(msg.sender).split("@")[0];
      const rawTier = args.find((a) => !a.startsWith("-"));
      const instant = args.some((a) => /^--(fast|instant)$/i.test(a));

      if (!rawTier) {
        return {
          executed: false,
          metadata: await msg.reply(
            `🎟️ *SCRATCH TICKETS*\n\n` +
              `🥉 *bronze* — $500  _(up to 5.5x + Rare Box)_\n` +
              `🥈 *silver* — $2,500  _(up to 5.5x + Epic Box)_\n` +
              `🥇 *gold* — $10,000  _(up to 5.5x + Premium Box)_\n\n` +
              `🎟️ *Usage :* ${prefix}${command} _*<bronze|silver|gold>*_\n\n> _Example: \`${prefix}${command} bronze\`_`,
          ),
        };
      }

      const res = await core.buyScratchTicket({
        platform: "WA",
        userId: selfId,
        userJid: msg.sender,
        userName: msg.pushName || selfId,
        chatId: msg.chat,
        rawTier,
        instant,
      });
      if (!res.ok) return { executed: false, metadata: await msg.reply(`❌ ${res.reason}`) };
      if (res.settled) return { executed: true, metadata: await msg.reply(formatWaScratchResult(res)) };

      const t = res.ticket;
      return {
        executed: true,
        metadata: await msg.reply(
          `${t.tierEmoji} *${t.tierLabel.toUpperCase()}*${res.resumed ? "  _(resumed)_" : ""}\n\n` +
            `⬜  ⬜  ⬜\n⬜  ⬜  ⬜\n⬜  ⬜  ⬜\n\n` +
            `_Reply with a number:_\n` +
            `1️⃣  🪙 Scratch Ticket!\n\n` +
            `> _cpk:sc:${t.gameId}_`,
        ),
      };
    },
  ),

  // Self-contained reply shortcuts (`1`, `2`, `3`) for High-Low, Wheel, Cups & Scratch
  cmd({ on: "text" }, async (sock, msg) => {
    const choice = String(msg.body || "").trim();
    if (!["1", "2", "3"].includes(choice)) return;
    if (!msg.quoted?.fromMe) return;
    const quotedText = String(msg.quoted.body || msg.quoted.text || "");
    if (!quotedText.includes("_cpk:")) return;
    if (!(await isLevelingEnabled("WA"))) {
      await msg.reply(Cg.RESPONSE.levelingDisabled.replaceAll("@prefix", Cg.BOT_PREFIX));
      return;
    }

    const selfId = msg.senderLidNum || String(msg.sender).split("@")[0];
    const busy = await checkActivityConflict({ platform: "WA", userId: selfId, requestedGroup: "game", prefix: Cg.BOT_PREFIX });
    if (busy.conflict) {
      await msg.reply(`💼 *BUSY WORKING!*\n\n${busy.reason}`);
      return;
    }
    const core = await ensureWaPackReady(sock);

    const hlMatch = quotedText.match(/_cpk:hl:([A-Z0-9-]+)_/i);
    if (hlMatch) {
      const act = choice === "1" ? "higher" : choice === "2" ? "lower" : "cashout";
      const res = await core.highLowAction("WA", selfId, act);
      if (!res.ok) {
        await msg.reply(`❌ ${res.reason}`);
        return;
      }
      await sendWaHighLow(msg, core, res);
      return;
    }

    const whMatch = quotedText.match(/_cpk:wh:(\d+):([^_\s]+)_/i);
    if (whMatch && choice === "1") {
      await sendWaWheel(msg, core, selfId, whMatch[1], whMatch[2]);
      return;
    }

    const cpMatch = quotedText.match(/_cpk:cp:([A-Z0-9-]+)_/i);
    if (cpMatch) {
      const res = await core.pickCup("WA", selfId, Number(choice));
      if (!res.ok) {
        await msg.reply(`❌ ${res.reason}`);
        return;
      }
      await msg.reply(formatWaCupsResult(res));
      return;
    }

    const scMatch = quotedText.match(/_cpk:sc:([A-Z0-9-]+)_/i);
    if (scMatch && choice === "1") {
      const res = await core.revealScratchTicket("WA", selfId);
      if (!res.ok) {
        await msg.reply(`❌ ${res.reason}`);
        return;
      }
      await msg.reply(formatWaScratchResult(res));
    }
  }),
];
