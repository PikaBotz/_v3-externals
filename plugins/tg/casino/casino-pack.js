// "for:anya.v3:tg@>=3.4.0"
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "#core/paths.js";
import Cg from "#config";
import { cmd } from "#core/plugins.js";
import { isLevelingEnabled } from "#core/leveling/index.js";
import { checkActivityConflict } from "#core/activity-guard.js";
import {
  b,
  cbReplyParams,
  code,
  esc,
  i,
  mention,
  quote,
  withSummoner,
} from "#tg/utils.js";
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

let tgTransportReady = false;
async function ensureTgPackReady(bot) {
  const core = await loadPackCore();
  if (!tgTransportReady && bot?.telegram) {
    tgTransportReady = true;
    core.registerCasinoPackTransport("TG", {
      async onNotice({ chatId, userId, userName, title, summary }) {
        if (!chatId) return;
        const html = `🎰 ${b(title)}\n\n${mention(userId, userName || userId)} — ${esc(summary)}`;
        await bot.telegram.sendMessage(chatId, html, { parse_mode: "HTML" }).catch(() => {});
      },
    });
  }
  void core.reconcileCasinoPack("TG").catch(() => {});
  return core;
}

function multipartCbReplyParams(ctx) {
  const params = cbReplyParams(ctx);
  if (params.reply_parameters && typeof params.reply_parameters === "object") {
    return { reply_parameters: JSON.stringify(params.reply_parameters) };
  }
  return params;
}

function rewardTagHtml(expAwarded, rpAwarded) {
  const parts = [];
  if (expAwarded > 0) parts.push(`+${expAwarded} EXP`);
  if (rpAwarded > 0) parts.push(`+${rpAwarded} RP`);
  return parts.length ? `  ${i(`(${parts.join(" • ")})`)}` : "";
}

function renderScratchGridHtml(grid) {
  return [
    `${grid[0]}  ${grid[1]}  ${grid[2]}`,
    `${grid[3]}  ${grid[4]}  ${grid[5]}`,
    `${grid[6]}  ${grid[7]}  ${grid[8]}`,
  ].join("\n");
}

function buildTgHighLowView(res, ownerId) {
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
  let reply_markup;
  if (settled) {
    caption =
      `🃏 ${b(`HIGH-LOW — ${statusText}`)}\n\n` +
      `${b("Card :")}  ${b(esc(formatCardShort(s.currentCard)))}  •  ${b("Streak :")}  ${s.streak} ${i(`(${s.multiplier.toFixed(2)}x)`)}\n\n` +
      `${b("Result :")}  ${code(formatSignedCash(s.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}\n` +
      `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`;
    reply_markup = {
      inline_keyboard: [[{ text: `🔄 Play ${formatCash(s.bet)} Again`, callback_data: `cpk:hlnew:${ownerId}:${s.bet}` }]],
    };
  } else {
    caption =
      `🃏 ${b("HIGH-LOW")}${res.tied ? `  ${i("(tie — push)")}` : res.resumed ? `  ${i("(resumed)")}` : ""}\n\n` +
      `${b("Card :")}  ${b(esc(formatCardShort(s.currentCard)))}  •  ${b("Streak :")}  ${s.streak} ${i(`(${s.multiplier.toFixed(2)}x)`)}\n` +
      `${b("Pending :")}  ${b(formatCash(Math.floor(s.bet * s.multiplier)))}  •  ${i(`Timeout: ${formatDurationCompact(s.expiresAt - Date.now())}`)}`;
    const row = [];
    if (res.odds.hiMult > 0) row.push({ text: `⬆️ Higher (${res.odds.hiMult.toFixed(2)}x)`, callback_data: `cpk:hl:${ownerId}:higher` });
    if (res.odds.loMult > 0) row.push({ text: `⬇️ Lower (${res.odds.loMult.toFixed(2)}x)`, callback_data: `cpk:hl:${ownerId}:lower` });
    const rows = [row];
    if (s.streak >= 1) {
      rows.push([{ text: `💰 Cash Out (${formatCash(Math.floor(s.bet * s.multiplier))})`, callback_data: `cpk:hl:${ownerId}:cashout` }]);
    }
    reply_markup = { inline_keyboard: rows };
  }
  return { caption, reply_markup, statusText, statusColor, settled, s };
}

async function sendTgHighLow(msg, core, res, ownerId) {
  const v = buildTgHighLowView(res, ownerId);
  try {
    const img = await core.highlowThumbnail({
      currentCard: v.s.currentCard,
      prevCard: v.s.prevCard,
      streak: v.s.streak,
      multiplier: v.s.multiplier,
      bet: v.s.bet,
      odds: res.odds || { hiMult: 0, loMult: 0 },
      statusText: v.statusText,
      statusColor: v.statusColor,
      delta: v.settled ? v.s.delta : null,
    });
    return {
      executed: true,
      metadata: await msg.reply({ photo: img, filename: "highlow.png", caption: v.caption, parse_mode: "HTML", reply_markup: v.reply_markup }),
    };
  } catch {
    return { executed: true, metadata: await msg.reply(v.caption, { parse_mode: "HTML", reply_markup: v.reply_markup }) };
  }
}

async function sendTgWheel(msg, core, userId, rawBet, rawPick) {
  const res = await core.playWheel("TG", userId, rawBet, rawPick);
  if (!res.ok) return { executed: false, metadata: await msg.html(`❌ ${esc(res.reason)}`) };

  const cIcon = res.color === "green" ? "🟢" : res.color === "red" ? "🔴" : "⚫";
  const caption =
    `🎡 ${b(`WHEEL — ${cIcon} ${res.landed} ${res.color.toUpperCase()}`)}\n\n` +
    `${b("Pick :")}  ${esc(res.pick.label)}\n` +
    `${b("Result :")}  ${res.won ? "✅ Won" : "❌ Lost"}  ${code(formatSignedCash(res.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}\n\n` +
    `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`;
  const reply_markup = {
    inline_keyboard: [[{ text: `🔄 Spin ${formatCash(res.bet)} (${rawPick})`, callback_data: `cpk:wh:${userId}:${res.bet}:${rawPick}` }]],
  };

  try {
    const img = await core.wheelThumbnail({
      landed: res.landed,
      color: res.color,
      pickLabel: res.pick.label,
      won: res.won,
      bet: res.bet,
      payout: res.payout,
    });
    return {
      executed: true,
      metadata: await msg.reply({ photo: img, filename: "wheel.png", caption, parse_mode: "HTML", reply_markup }),
    };
  } catch {
    return { executed: true, metadata: await msg.reply(caption, { parse_mode: "HTML", reply_markup }) };
  }
}

function formatTgCupsResult(res) {
  const row = [1, 2, 3].map((n) => (n === res.winningCup ? "💎" : "🥤")).join("    ");
  return (
    `🥤 ${b(`CUPS — ${res.won ? "FOUND THE GEM!" : "EMPTY CUP"}`)}\n\n` +
    `${row}\n\n` +
    `${b("Picked :")}  Cup #${res.picked}  •  ${b("Gem :")}  Cup #${res.winningCup}\n` +
    `${b("Result :")}  ${code(formatSignedCash(res.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}\n\n` +
    `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`
  );
}

function formatTgScratchResult(res) {
  const t = res.ticket;
  const boxLine = res.boxMeta ? `\n🎁 ${b("Bonus Loot :")}  +1× ${res.boxMeta.icon} ${b(esc(res.boxMeta.name))}` : "";
  return (
    `${t.tierEmoji} ${b(`${t.tierLabel.toUpperCase()} — ${t.outcome.label}`)}\n\n` +
    `${renderScratchGridHtml(t.grid)}\n\n` +
    `${b("Result :")}  ${code(formatSignedCash(res.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}${boxLine}\n\n` +
    `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`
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
      platform: "TG",
      usage: "<amount | higher | lower | cashout>",
      desc: "Restart-proof High-Low card streak with dynamic odds, canvas card & 15m auto-cashout.",
      exp: 0,
    },
    async (bot, msg, { args, prefix, command }) => {
      const core = await ensureTgPackReady(bot);
      const sub = String(args[0] || "").trim().toLowerCase();

      if (["hi", "high", "higher", "up", "lo", "low", "lower", "down", "cashout", "cash", "take", "stop"].includes(sub)) {
        const res = await core.highLowAction("TG", msg.sender, sub);
        if (!res.ok) return { executed: false, metadata: await msg.html(`❌ ${esc(res.reason)}`) };
        return sendTgHighLow(msg, core, res, msg.sender);
      }

      if (!sub) {
        return {
          executed: false,
          metadata: await msg.html(
            `🃏 ${b("Usage :")} ${esc(`${prefix}${command}`)} <b><i>${esc("<amount|half|all>")}</i></b>\n\n<blockquote><i>Example: ${code(`${prefix}${command} 500`)}</i></blockquote>`,
          ),
        };
      }

      const res = await core.startHighLow({
        platform: "TG",
        userId: msg.sender,
        userName: msg.pushName || msg.sender,
        chatId: msg.chat,
        rawBet: sub,
      });
      if (!res.ok) return { executed: false, metadata: await msg.html(`❌ ${esc(res.reason)}`) };
      return sendTgHighLow(msg, core, res, msg.sender);
    },
  ),

  cmd(
    {
      name: "dice",
      alias: ["roll"],
      react: "🎲",
      category: "casino",
      levelingRequired: true,
      platform: "TG",
      usage: "<amount> <low|high|7|2-12>",
      desc: "Roll 2d6 — bet Low (2–6), High (8–12), Lucky 7, or exact sum 2–12 (95% RTP).",
      exp: 0,
    },
    async (bot, msg, { args, prefix, command }) => {
      const core = await ensureTgPackReady(bot);
      let rawBet = args[0];
      let rawPick = args[1];
      if (rawBet && core.parseDicePick(rawBet) && rawPick && !core.parseDicePick(rawPick)) {
        [rawBet, rawPick] = [rawPick, rawBet];
      }
      if (!rawBet || !rawPick) {
        return {
          executed: false,
          metadata: await msg.html(
            `🎲 ${b("Usage :")} ${esc(`${prefix}${command}`)} <b><i>${esc("<amount> <low|high|7|2-12>")}</i></b>\n\n<blockquote><i>Example: ${code(`${prefix}${command} 500 high`)}</i></blockquote>`,
          ),
        };
      }
      const res = await core.playDice("TG", msg.sender, rawBet, rawPick);
      if (!res.ok) return { executed: false, metadata: await msg.html(`❌ ${esc(res.reason)}`) };

      const html =
        `🎲 ${b("DICE ROLL")}\n\n` +
        `${res.faces}   →   ${b(String(res.sum))}\n\n` +
        `${b("Pick :")}  ${esc(res.pick.label)}  ${i(`(${res.pick.multiplier}x)`)}\n` +
        `${b("Result :")}  ${res.won ? "✅ Won" : "❌ Lost"}  ${code(formatSignedCash(res.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}\n\n` +
        `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`;
      return {
        executed: true,
        metadata: await msg.reply(html, {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[{ text: `🎲 Roll ${formatCash(res.bet)} (${rawPick})`, callback_data: `cpk:dc:${msg.sender}:${res.bet}:${rawPick}` }]],
          },
        }),
      };
    },
  ),

  cmd(
    {
      name: "wheel",
      alias: ["croulette", "spin"],
      react: "🎡",
      category: "casino",
      levelingRequired: true,
      platform: "TG",
      usage: "<amount> <red|black|green|odd|even|1st|2nd|3rd|0-36>",
      desc: "Spin the European Roulette wheel with a live wheel card (up to 35x).",
      exp: 0,
    },
    async (bot, msg, { args, prefix, command }) => {
      const core = await ensureTgPackReady(bot);
      let rawBet = args[0];
      let rawPick = args[1];
      if (rawBet && core.parseWheelPick(rawBet) && rawPick && !core.parseWheelPick(rawPick)) {
        [rawBet, rawPick] = [rawPick, rawBet];
      }
      if (!rawBet || !rawPick) {
        return {
          executed: false,
          metadata: await msg.html(
            `🎡 ${b("Usage :")} ${esc(`${prefix}${command}`)} <b><i>${esc("<amount> <red|black|green|odd|even|0-36>")}</i></b>\n\n<blockquote><i>Example: ${code(`${prefix}${command} 500 red`)}</i></blockquote>`,
          ),
        };
      }
      return sendTgWheel(msg, core, msg.sender, rawBet, rawPick);
    },
  ),

  cmd(
    {
      name: "cups",
      alias: ["shells"],
      react: "🥤",
      category: "casino",
      levelingRequired: true,
      platform: "TG",
      usage: "<amount> [1|2|3]",
      desc: "3-cup shell game — find the hidden gem for 2.85x (5m auto-pick timeout).",
      exp: 0,
    },
    async (bot, msg, { args, prefix, command }) => {
      const core = await ensureTgPackReady(bot);
      if (!args[0]) {
        return {
          executed: false,
          metadata: await msg.html(
            `🥤 ${b("Usage :")} ${esc(`${prefix}${command}`)} <b><i>${esc("<amount> [1|2|3]")}</i></b>\n\n<blockquote><i>Example: ${code(`${prefix}${command} 500`)}</i></blockquote>`,
          ),
        };
      }
      const res = await core.startCups({
        platform: "TG",
        userId: msg.sender,
        userName: msg.pushName || msg.sender,
        chatId: msg.chat,
        rawBet: args[0],
        instantPick: args[1] || null,
      });
      if (!res.ok) return { executed: false, metadata: await msg.html(`❌ ${esc(res.reason)}`) };
      if (res.settled) return { executed: true, metadata: await msg.html(formatTgCupsResult(res)) };

      const s = res.session;
      const html =
        `🥤 ${b("3-CUP SHELL GAME")}${res.resumed ? `  ${i("(resumed)")}` : ""}\n\n` +
        `🥤    🥤    🥤\n\n` +
        `${b("Bet :")}  ${b(formatCash(s.bet))}  •  ${b("Payout :")}  2.85x`;
      return {
        executed: true,
        metadata: await msg.reply(html, {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [
                { text: "🥤 Cup 1", callback_data: `cpk:cp:${msg.sender}:1` },
                { text: "🥤 Cup 2", callback_data: `cpk:cp:${msg.sender}:2` },
                { text: "🥤 Cup 3", callback_data: `cpk:cp:${msg.sender}:3` },
              ],
            ],
          },
        }),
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
      platform: "TG",
      usage: "<amount> <player|banker|tie>",
      desc: "Authentic Punto Banco Baccarat (Player 1.95x, Banker 1.92x, Tie 9x).",
      exp: 0,
    },
    async (bot, msg, { args, prefix, command }) => {
      const core = await ensureTgPackReady(bot);
      let rawBet = args[0];
      let rawSide = args[1];
      if (rawBet && core.normalizeBaccaratSide(rawBet) && rawSide) {
        [rawBet, rawSide] = [rawSide, rawBet];
      }
      if (!rawBet || !rawSide) {
        return {
          executed: false,
          metadata: await msg.html(
            `🎴 ${b("Usage :")} ${esc(`${prefix}${command}`)} <b><i>${esc("<amount> <player|banker|tie>")}</i></b>\n\n<blockquote><i>Example: ${code(`${prefix}${command} 1000 banker`)}</i></blockquote>`,
          ),
        };
      }
      const res = await core.playBaccarat("TG", msg.sender, rawBet, rawSide);
      if (!res.ok) return { executed: false, metadata: await msg.html(`❌ ${esc(res.reason)}`) };

      const pHand = res.playerCards.map(formatCardShort).join("  ");
      const bHand = res.bankerCards.map(formatCardShort).join("  ");
      const badge = res.result === "win" ? "✅ Won" : res.result === "push" ? "🤝 Push" : "❌ Lost";
      const html =
        `🎴 ${b(`BACCARAT — ${res.winner.toUpperCase()} WINS`)}\n\n` +
        `${b("Player :")}  ${esc(pHand)}  ${b(`(${res.pVal})`)}\n` +
        `${b("Banker :")}  ${esc(bHand)}  ${b(`(${res.bVal})`)}\n\n` +
        `${b("Your Bet :")}  ${res.side.toUpperCase()} — ${badge}  ${code(formatSignedCash(res.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}\n` +
        `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`;
      return { executed: true, metadata: await msg.html(html) };
    },
  ),

  cmd(
    {
      name: "scratch",
      alias: ["scratchcard"],
      react: "🎟️",
      category: "casino",
      levelingRequired: true,
      platform: "TG",
      usage: "<bronze|silver|gold> [--fast]",
      desc: "Buy a Bronze ($500), Silver ($2,500), or Gold ($10,000) scratch ticket for Cash & Mystery Boxes.",
      exp: 0,
    },
    async (bot, msg, { args, prefix, command }) => {
      const core = await ensureTgPackReady(bot);
      const rawTier = args.find((a) => !a.startsWith("-"));
      const instant = args.some((a) => /^--(fast|instant)$/i.test(a));

      if (!rawTier) {
        const html =
          `🎟️ ${b("SCRATCH TICKETS")}\n\n` +
          `🥉 ${b("bronze")} — $500  ${i("(up to 5.5x + Rare Box)")}\n` +
          `🥈 ${b("silver")} — $2,500  ${i("(up to 5.5x + Epic Box)")}\n` +
          `🥇 ${b("gold")} — $10,000  ${i("(up to 5.5x + Premium Box)")}\n\n` +
          `<blockquote><i>Example: ${code(`${prefix}${command} bronze`)} — or tap a tier below</i></blockquote>`;
        return {
          executed: false,
          metadata: await msg.reply(html, {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [
                [
                  { text: "🥉 Bronze ($500)", callback_data: `cpk:scbuy:${msg.sender}:bronze` },
                  { text: "🥈 Silver ($2.5k)", callback_data: `cpk:scbuy:${msg.sender}:silver` },
                  { text: "🥇 Gold ($10k)", callback_data: `cpk:scbuy:${msg.sender}:gold` },
                ],
              ],
            },
          }),
        };
      }

      const res = await core.buyScratchTicket({
        platform: "TG",
        userId: msg.sender,
        userName: msg.pushName || msg.sender,
        chatId: msg.chat,
        rawTier,
        instant,
      });
      if (!res.ok) return { executed: false, metadata: await msg.html(`❌ ${esc(res.reason)}`) };
      if (res.settled) return { executed: true, metadata: await msg.html(formatTgScratchResult(res)) };

      const t = res.ticket;
      const html =
        `${t.tierEmoji} ${b(t.tierLabel.toUpperCase())}${res.resumed ? `  ${i("(resumed)")}` : ""}\n\n` +
        `⬜  ⬜  ⬜\n⬜  ⬜  ⬜\n⬜  ⬜  ⬜\n\n` +
        quote("Tap below to scratch and reveal your 3×3 grid!");
      return {
        executed: true,
        metadata: await msg.reply(html, {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[{ text: "🪙 Scratch Ticket!", callback_data: `cpk:sc:${msg.sender}:reveal` }]],
          },
        }),
      };
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (bot, ctx, { data }) => {
    if (!data || !data.startsWith("cpk:")) return;
    const parts = data.split(":");
    const kind = parts[1];
    const ownerId = parts[2];
    const tapperId = String(ctx.from?.id ?? "");
    const chatId = ctx.callbackQuery?.message?.chat?.id;
    const answer = (txt = "", alert = false) => ctx.answerCbQuery(txt, { show_alert: alert }).catch(() => null);
    if (chatId === undefined) return answer();
    if (ownerId && tapperId !== ownerId) return answer("⛔ This isn't your game!", true);
    if (!(await isLevelingEnabled("TG"))) {
      return answer(Cg.RESPONSE.levelingDisabled.replaceAll("@prefix", Cg.BOT_PREFIX), true);
    }
    const busy = await checkActivityConflict({ platform: "TG", userId: tapperId, requestedGroup: "game", prefix: Cg.BOT_PREFIX });
    if (busy.conflict) {
      return answer(`💼 ${busy.reason.slice(0, 190)}`, true);
    }

    try {
      const core = await ensureTgPackReady(bot);

      if (kind === "hl" || kind === "hlnew") {
        const arg = parts[3];
        const res =
          kind === "hlnew"
            ? await core.startHighLow({
                platform: "TG",
                userId: tapperId,
                userName: ctx.from?.first_name || tapperId,
                chatId: String(chatId),
                rawBet: arg,
              })
            : await core.highLowAction("TG", tapperId, arg);

        if (!res.ok) return answer(`❌ ${res.reason}`, true);
        await answer(kind === "hlnew" ? "🃏 Dealing..." : `🃏 ${arg.toUpperCase()}!`);
        const v = buildTgHighLowView(res, ownerId);
        const caption = withSummoner(ctx.from, v.caption);
        try {
          const img = await core.highlowThumbnail({
            currentCard: v.s.currentCard,
            prevCard: v.s.prevCard,
            streak: v.s.streak,
            multiplier: v.s.multiplier,
            bet: v.s.bet,
            odds: res.odds || { hiMult: 0, loMult: 0 },
            statusText: v.statusText,
            statusColor: v.statusColor,
            delta: v.settled ? v.s.delta : null,
          });
          await ctx.telegram.sendPhoto(chatId, { source: img, filename: "highlow.png" }, { caption, parse_mode: "HTML", reply_markup: v.reply_markup, ...multipartCbReplyParams(ctx) });
        } catch {
          await ctx.telegram.sendMessage(chatId, caption, { parse_mode: "HTML", reply_markup: v.reply_markup, ...cbReplyParams(ctx) });
        }
        return;
      }

      if (kind === "dc") {
        const [, , , bet, pick] = parts;
        await answer("🎲 Rolling...");
        const res = await core.playDice("TG", tapperId, bet, pick);
        if (!res.ok) return ctx.telegram.sendMessage(chatId, withSummoner(ctx.from, `❌ ${esc(res.reason)}`), { parse_mode: "HTML", ...cbReplyParams(ctx) });
        const html = withSummoner(
          ctx.from,
          `🎲 ${b("DICE ROLL")}\n\n` +
            `${res.faces}   →   ${b(String(res.sum))}\n\n` +
            `${b("Pick :")}  ${esc(res.pick.label)}  ${i(`(${res.pick.multiplier}x)`)}\n` +
            `${b("Result :")}  ${res.won ? "✅ Won" : "❌ Lost"}  ${code(formatSignedCash(res.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}\n\n` +
            `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`,
        );
        await ctx.telegram.sendMessage(chatId, html, {
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: `🎲 Roll ${formatCash(res.bet)} (${pick})`, callback_data: `cpk:dc:${ownerId}:${res.bet}:${pick}` }]] },
          ...cbReplyParams(ctx),
        });
        return;
      }

      if (kind === "wh") {
        const [, , , bet, pick] = parts;
        await answer("🎡 Spinning...");
        const res = await core.playWheel("TG", tapperId, bet, pick);
        if (!res.ok) return ctx.telegram.sendMessage(chatId, withSummoner(ctx.from, `❌ ${esc(res.reason)}`), { parse_mode: "HTML", ...cbReplyParams(ctx) });
        const cIcon = res.color === "green" ? "🟢" : res.color === "red" ? "🔴" : "⚫";
        const caption = withSummoner(
          ctx.from,
          `🎡 ${b(`WHEEL — ${cIcon} ${res.landed} ${res.color.toUpperCase()}`)}\n\n` +
            `${b("Pick :")}  ${esc(res.pick.label)}\n` +
            `${b("Result :")}  ${res.won ? "✅ Won" : "❌ Lost"}  ${code(formatSignedCash(res.delta))}${rewardTagHtml(res.expAwarded, res.rpAwarded)}\n\n` +
            `💵 ${b("Wallet :")}  ${b(formatCash(res.wallet))}`,
        );
        const reply_markup = {
          inline_keyboard: [[{ text: `🔄 Spin ${formatCash(res.bet)} (${pick})`, callback_data: `cpk:wh:${ownerId}:${res.bet}:${pick}` }]],
        };
        try {
          const img = await core.wheelThumbnail({
            landed: res.landed,
            color: res.color,
            pickLabel: res.pick.label,
            won: res.won,
            bet: res.bet,
            payout: res.payout,
          });
          await ctx.telegram.sendPhoto(chatId, { source: img, filename: "wheel.png" }, { caption, parse_mode: "HTML", reply_markup, ...multipartCbReplyParams(ctx) });
        } catch {
          await ctx.telegram.sendMessage(chatId, caption, { parse_mode: "HTML", reply_markup, ...cbReplyParams(ctx) });
        }
        return;
      }

      if (kind === "cp") {
        const cupNum = Number(parts[3]);
        const res = await core.pickCup("TG", tapperId, cupNum);
        if (!res.ok) return answer(`❌ ${res.reason}`, true);
        await answer(res.won ? "💎 Found it!" : "🥤 Empty!");
        await ctx.telegram.sendMessage(chatId, withSummoner(ctx.from, formatTgCupsResult(res)), {
          parse_mode: "HTML",
          ...cbReplyParams(ctx),
        });
        return;
      }

      if (kind === "sc" || kind === "scbuy") {
        const res =
          kind === "scbuy"
            ? await core.buyScratchTicket({
                platform: "TG",
                userId: tapperId,
                userName: ctx.from?.first_name || tapperId,
                chatId: String(chatId),
                rawTier: parts[3],
                instant: true,
              })
            : await core.revealScratchTicket("TG", tapperId);
        if (!res.ok) return answer(`❌ ${res.reason}`, true);
        await answer(res.won ? "🎉 Winner!" : "💨 No match");
        await ctx.telegram.sendMessage(chatId, withSummoner(ctx.from, formatTgScratchResult(res)), {
          parse_mode: "HTML",
          ...cbReplyParams(ctx),
        });
      }
    } catch (err) {
      global.logIt?.warn?.(`TG CasinoPack callback failed: ${err?.message || err}`, { label: "[CASINO-PACK]" });
      await answer("⚠️ Something went wrong.", true);
    }
  }),
];
