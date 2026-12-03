// "for:anya.v3:tg@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { cooldownForSpecificCommands } from "#core/cooldown.js";
import func from "#core/utilities.js";
import { Leveling } from "#core/leveling/index.js";
import { H, withSummoner, cbReplyParams } from "#tg/utils.js";
import { TowersLogic } from "../../shared/arcade/towers.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/arcade/towers.core.js",
      path: "plugins/shared/arcade/towers.core.js",
    },
  ],
};

const { b, i, code, quote } = H;
const ARCADE = "ARCADE";
const money = (amount) => ({ amount, id: "money", name: "money", update: "add", icon: "💵" });

const locks = new Map();
async function withLock(key, fn) {
  while (locks.get(key)) await new Promise((r) => setTimeout(r, 50));
  locks.set(key, true);
  try {
    return await fn();
  } finally {
    locks.set(key, false);
  }
}

async function safeEdit(telegram, chatId, messageId, text, replyMarkup) {
  try {
    await telegram.editMessageText(chatId, messageId, undefined, text, {
      parse_mode: "HTML",
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  } catch (err) {
    const desc = err?.response?.description || err?.message || "";
    if (!/not modified|message to edit not found|message can't be edited/i.test(desc)) throw err;
  }
}

async function consumeTowersPremiumCredit(ownerId) {
  const bot = await global.db.get({ category: "SYSTEM.TG", id: "single_instance" });
  if (!bot?.premium) return { ok: true };
  const tgOwner = String(process.env.TELEGRAM_OWNER_ID || "").replace(/^@/, "");
  const isMod = String(ownerId) === tgOwner || bot.modlist?.some((item) => String(item.id) === String(ownerId) && (!item.validity || item.validity >= Date.now()));
  if (isMod) return { ok: true };

  const user = await global.db.get({ category: "USER.TG", id: ownerId });
  if (!user) return { ok: true };
  const resetMs = Cg.PREMIUM_RESET_TIME * 3600000;
  let credits = user.premium?.credits ?? Cg.DEFAULT_PREMIUM_CREDITS;
  let update = user.premium?.update || 0;
  if (!user.premium || Date.now() - update > resetMs) {
    credits = Cg.DEFAULT_PREMIUM_CREDITS;
    update = Date.now();
  }
  if (credits < 1) {
    const secs = Math.max(0, Math.ceil((update + resetMs - Date.now()) / 1000));
    return { ok: false, reason: `⚠️ Out of premium credits! Resets in ${func.secondsToDHMS(secs)}.` };
  }
  await global.db.create({
    category: "USER.TG",
    id: ownerId,
    data: { ...user, premium: { ...user.premium, credits: credits - 1, update } },
  });
  return { ok: true };
}

const towersLevelText = () => b("Choose your Towers Level 🏢");
const towersLevelKeyboard = (ownerId) => ({
  inline_keyboard: [
    [{ text: "500 💵 Entry | 4 Doors", callback_data: `tw:${ownerId}:lvl:1` }],
    [{ text: "2,500 💵 Entry | 3 Doors", callback_data: `tw:${ownerId}:lvl:2` }],
    [{ text: "10,000 💵 Entry | 2 Doors", callback_data: `tw:${ownerId}:lvl:3` }],
    [{ text: "📚 See instructions", callback_data: `tw:${ownerId}:info` }],
  ],
});

const towersInstructionsText = () =>
  `${b("🏢 TOWERS - HOW TO PLAY")}\n\n` +
  `1️⃣ Pick a difficulty level (2, 3, or 4 doors per floor).\n` +
  `2️⃣ Climb all 8 floors starting from Floor 1.\n` +
  `3️⃣ Tap a door button 🚪 on your current floor.\n` +
  `4️⃣ Safe doors ✅ raise your multiplier!\n` +
  `5️⃣ A bomb 💣 collapses the tower and loses your entry fee.\n` +
  `6️⃣ Tap ${b("Cash Out")} anytime after clearing 1 floor to lock in your winnings!`;

const towersBoardText = (session, note = "") => {
  const mult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
  const pending = Math.floor(session.entry * mult);
  const board = TowersLogic.renderBoard(session.board, session.currentRow, false, -1, { raw: true });
  return (
    `${b(`🏢 TOWERS [Multiplier: ${mult.toFixed(2)}x]`) }\n` +
    `${quote(`Level ${session.level}  |  Floor ${session.currentRow + 1}/${session.rows}`) }\n\n` +
    `<pre>${board}</pre>\n\n` +
    `${b(`💰 Pending: ${pending.toLocaleString()} 💵`) }\n` +
    `${i("Tap a door on your current floor, or tap Cash Out.")}` +
    `${note ? `\n\n${note}` : ""}`
  );
};

const towersKeyboard = (session, ownerId) => {
  const doorRow = Array.from({ length: session.cols }, (_, c) => ({
    text: `🚪 Door ${c + 1}`,
    callback_data: `tw:${ownerId}:pick:${c}`,
  }));
  const mult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
  const pending = Math.floor(session.entry * mult);
  return {
    inline_keyboard: [
      doorRow,
      [
        {
          text:
            session.currentRow > 0
              ? `💰 Cash Out (${pending.toLocaleString()} 💵)`
              : "🔒 Clear 1 floor to Cash Out",
          callback_data: `tw:${ownerId}:cashout`,
        },
      ],
    ],
  };
};

const towersEndKeyboard = (ownerId, won) => ({
  inline_keyboard: [[{ text: won ? "🔄 Replay" : "🔄 Retry", callback_data: `tw:${ownerId}:again` }]],
});

async function towersClose(owner, dbData, session, telegram, text, won) {
  delete dbData.sessions[owner];
  await global.db.create({ category: ARCADE, id: "towers_sessions", data: dbData });
  await safeEdit(telegram, session.chatId, session.messageId, text, towersEndKeyboard(owner, won));
}

export default [
  cmd(
    {
      name: "towers",
      alias: ["tower"],
      react: "🏢",
      category: "arcade",
      platform: "TG",
      premium: true,
      desc: "Climb the 8-floor tower using interactive buttons! Avoid bombs to multiply your money.",
    },
    async (_bot, msg, { args }) => {
      if (args[0] && /^--info$/i.test(args[0])) {
        return { executed: false, metadata: await msg.html(towersInstructionsText()) };
      }

      return withLock("towers", async () => {
        const dbData = (await global.db.get({ category: ARCADE, id: "towers_sessions" })) || { sessions: {} };
        dbData.sessions ||= {};
        const sender = msg.sender;
        const existing = dbData.sessions[sender];

        if (existing) {
          if (existing.messageId) {
            await safeEdit(msg.telegram, existing.chatId, existing.messageId, i("This tower moved below."), {
              inline_keyboard: [],
            }).catch(() => null);
          }
          const resumed = await msg.reply(towersBoardText(existing, b("⚠️ You already have an active climb!")), {
            parse_mode: "HTML",
            reply_markup: towersKeyboard(existing, sender),
          });
          existing.chatId = msg.chat;
          existing.messageId = resumed.message_id;
          await global.db.create({ category: ARCADE, id: "towers_sessions", data: dbData });
          return { executed: false, metadata: resumed };
        }

        const level = parseInt(args[0]);
        if (![1, 2, 3].includes(level)) {
          return {
            executed: false,
            metadata: await msg.reply(towersLevelText(), {
              parse_mode: "HTML",
              reply_markup: towersLevelKeyboard(sender),
            }),
          };
        }

        const check = cooldownForSpecificCommands(sender, "towers", 60 * 1000, 3);
        if (check?.cooldown) {
          return {
            executed: false,
            metadata: await msg.html(`${b("Towers Cooldown! 🧊")}\n\nLimit reached (3 games/min). Try again in ${b(check.time)}.`),
          };
        }

        const cfg = TowersLogic.config[level];
        const lvl = await Leveling.init(sender);
        if ((lvl.user.money || 0) < cfg.entry) {
          return {
            executed: false,
            metadata: await msg.html(`⚠️ ${b("Insufficient Funds!")}\n\nYou need at least ${cfg.entry.toLocaleString()} 💵 for Level ${level}.`),
          };
        }

        await lvl.addUserItems([{ amount: cfg.entry, id: "money", name: "money", update: "deduct", icon: "💵" }]);

        const session = {
          chatId: msg.chat,
          level,
          entry: cfg.entry,
          rows: cfg.rows,
          cols: cfg.cols,
          bombs: cfg.bombs,
          board: TowersLogic.createBoard(cfg.rows, cfg.cols, cfg.bombs),
          currentRow: 0,
          startTime: Date.now(),
        };
        const sent = await msg.reply(towersBoardText(session), {
          parse_mode: "HTML",
          reply_markup: towersKeyboard(session, sender),
        });
        session.messageId = sent.message_id;
        dbData.sessions[sender] = session;
        await global.db.create({ category: ARCADE, id: "towers_sessions", data: dbData });

        return { executed: true, metadata: sent, usePremiumCredit: 1 };
      });
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || !data.startsWith("tw:")) return;

    const parts = data.split(":");
    const owner = parts[1];
    const action = parts[2];
    const tapperId = String(ctx.from?.id ?? "");
    const answer = (text, showAlert = false) =>
      ctx.answerCbQuery(text, { show_alert: showAlert }).catch(() => null);

    if (!owner || tapperId !== owner) {
      return answer("⛔ This isn't your Towers game!", false);
    }

    const telegram = ctx.telegram;
    const cbMsg = ctx.callbackQuery?.message;
    const chatId = cbMsg?.chat?.id;
    const msgId = cbMsg?.message_id;
    if (chatId === undefined || msgId === undefined) return answer();

    if (action === "info") {
      await answer();
      return safeEdit(telegram, chatId, msgId, towersInstructionsText(), {
        inline_keyboard: [[{ text: "⬅️ Back to Levels", callback_data: `tw:${owner}:menu` }]],
      });
    }

    if (action === "menu") {
      await answer();
      return safeEdit(telegram, chatId, msgId, towersLevelText(), towersLevelKeyboard(owner));
    }

    if (action === "again") {
      await telegram.editMessageReplyMarkup(chatId, msgId, undefined, { inline_keyboard: [] }).catch(() => null);
      await answer();
      await telegram.sendMessage(chatId, withSummoner(ctx.from, towersLevelText()), {
        parse_mode: "HTML",
        reply_markup: towersLevelKeyboard(owner),
        ...cbReplyParams(ctx),
      });
      return;
    }

    if (action === "lvl") {
      const level = Number.parseInt(parts[3], 10);
      if (![1, 2, 3].includes(level)) return answer();

      return withLock("towers", async () => {
        const dbData = (await global.db.get({ category: ARCADE, id: "towers_sessions" })) || { sessions: {} };
        dbData.sessions ||= {};
        if (dbData.sessions[owner]) {
          const ex = dbData.sessions[owner];
          ex.chatId = String(chatId);
          ex.messageId = msgId;
          await global.db.create({ category: ARCADE, id: "towers_sessions", data: dbData });
          await answer("⚠️ Resuming your active climb!");
          return safeEdit(telegram, chatId, msgId, towersBoardText(ex), towersKeyboard(ex, owner));
        }

        const check = cooldownForSpecificCommands(owner, "towers", 60 * 1000, 3);
        if (check?.cooldown) return answer(`🧊 Cooldown! Try again in ${check.time}.`, true);

        const cfg = TowersLogic.config[level];
        const lvl = await Leveling.init(owner);
        if ((lvl.user.money || 0) < cfg.entry) {
          return answer(`⚠️ You need ${cfg.entry.toLocaleString()} 💵 for Level ${level}.`, true);
        }

        const prem = await consumeTowersPremiumCredit(owner);
        if (!prem.ok) return answer(prem.reason, true);

        await lvl.addUserItems([{ amount: cfg.entry, id: "money", name: "money", update: "deduct", icon: "💵" }]);

        const session = {
          chatId: String(chatId),
          messageId: msgId,
          level,
          entry: cfg.entry,
          rows: cfg.rows,
          cols: cfg.cols,
          bombs: cfg.bombs,
          board: TowersLogic.createBoard(cfg.rows, cfg.cols, cfg.bombs),
          currentRow: 0,
          startTime: Date.now(),
        };
        dbData.sessions[owner] = session;
        await global.db.create({ category: ARCADE, id: "towers_sessions", data: dbData });

        await answer(`🏢 Level ${level} started!`);
        await safeEdit(telegram, chatId, msgId, towersBoardText(session), towersKeyboard(session, owner));
      });
    }

    await withLock("towers", async () => {
      const dbData = await global.db.get({ category: ARCADE, id: "towers_sessions" });
      const session = dbData?.sessions?.[owner];
      if (!session || String(session.chatId) !== String(chatId) || Number(session.messageId) !== Number(msgId)) {
        await answer("⏳ This Towers game has ended.");
        await telegram.editMessageReplyMarkup(chatId, msgId, undefined, { inline_keyboard: [] }).catch(() => null);
        return;
      }

      const lvl = await Leveling.init(owner);

      if (action === "cashout") {
        if (session.currentRow === 0) return answer("⚠️ Clear at least 1 floor first!", true);
        const mult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
        const payout = Math.floor(session.entry * mult);
        await lvl.addUserItems([money(payout)]);
        const autopsy = TowersLogic.renderBoard(session.board, session.currentRow, true, -1, { raw: true });
        await answer(`💰 Cashed out ${payout.toLocaleString()} 💵!`);
        return towersClose(
          owner,
          dbData,
          session,
          telegram,
          `${b("💰 CASHOUT SUCCESSFUL!")}\n\n${b("Multiplier:")} ${code(`${mult.toFixed(2)}x`)}\n${b("Profit:")} +${(payout - session.entry).toLocaleString()} 💵\n${b(`Total Payout: ${payout.toLocaleString()} 💵`) }\n\n<pre>${autopsy}</pre>`,
          true,
        );
      }

      if (action !== "pick") return answer();
      const col = Number.parseInt(parts[3], 10);
      if (!Number.isInteger(col) || col < 0 || col >= session.cols) return answer();

      session.board[session.currentRow][col].picked = true;
      if (session.board[session.currentRow][col].type === "bomb") {
        const autopsy = TowersLogic.renderBoard(session.board, session.currentRow, true, col, { raw: true });
        await answer("💥 TOWER COLLAPSED!");
        return towersClose(
          owner,
          dbData,
          session,
          telegram,
          `${code("💥💥 TOWER COLLAPSED! 💥💥")}\n\n${b("You hit a bomb! Game Over.")}\n${i(`You lost your ${session.entry.toLocaleString()} 💵 entry fee.`) }\n\n<pre>${autopsy}</pre>`,
          false,
        );
      }

      session.currentRow++;

      if (session.currentRow === session.rows) {
        const mult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
        const payout = Math.floor(session.entry * mult);
        const boxType = session.level >= 2 ? "epic" : "premium";
        await lvl.addExp(3000, { silent: true });
        await lvl.addUserItems([
          money(payout),
          { amount: 1, id: `mysterybox_${boxType}`, name: `${boxType} mysterybox`, update: "add", icon: "🎁" },
        ]);
        const autopsy = TowersLogic.renderBoard(session.board, session.currentRow, true, -1, { raw: true });
        await answer("🏆 TOP FLOOR REACHED!");
        return towersClose(
          owner,
          dbData,
          session,
          telegram,
          `${b("🏆 TOP FLOOR REACHED! 🏆")}\n\n<pre>${autopsy}</pre>\n\n${b("Multiplier:")} ${code(`${mult.toFixed(2)}x`)}\n+ ${payout.toLocaleString()} 💵\n+ 3000 EXP\n🎁 + 1 ${boxType} Mysterybox`,
          true,
        );
      }

      await global.db.create({ category: ARCADE, id: "towers_sessions", data: dbData });
      const mult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
      await answer(`✅ Safe! Floor ${session.currentRow + 1} (${mult.toFixed(2)}x)`);
      await safeEdit(telegram, chatId, msgId, towersBoardText(session), towersKeyboard(session, owner));
    });
  }),
];
