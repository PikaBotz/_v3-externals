// "for:anya.v3:wa@>=3.1.0"

import { cmd } from "#core/plugins.js";
import { cooldownForSpecificCommands } from "#core/cooldown.js";
import { Leveling } from "#core/leveling/index.js";
import { TowersLogic } from "../../shared/arcade/towers.core.js";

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

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/arcade/towers.core.js",
      path: "plugins/shared/arcade/towers.core.js",
    },
  ],
};

export default [
  cmd(
    {
      name: "towers",
      alias: ["tower"],
      react: "🏢",
      category: "arcade",
      platform: "WA",
      premium: true,
      desc: "Climb the tower! Pick safe doors to multiply your money, but avoid the bombs.",
    },
    async (AnyaBotV3, msg, { args, prefix, command }) => {
      if (args[0] && /^--info$/i.test(args[0])) {
        const infoText =
          `*🏢 TOWERS - HOW TO PLAY*\n\n` +
          `1️⃣ Start a game using \`${prefix + command} <level>\`.\n` +
          `2️⃣ You will see a tower with 8 floors.\n` +
          `3️⃣ Start at the bottom row (indicated by ⬅️).\n` +
          `4️⃣ Reply with a door number (e.g., \`1\`, \`2\`, \`3\`) to pick a box on your current floor.\n` +
          `5️⃣ If it's safe ✅, you move up one floor and your multiplier increases!\n` +
          `6️⃣ If it's a bomb 💣, the tower collapses and you lose your entry fee.\n` +
          `7️⃣ Type \`cashout\` at any time to take your pending money and leave!`;
        return { executed: false, metadata: await msg.reply(infoText) };
      }

      const check = cooldownForSpecificCommands(msg.sender, "towers", 60 * 1000, 3);
      if (check?.cooldown) {
        return {
          executed: false,
          metadata: await msg.reply(
            `_*Towers Cooldown! 🧊*_\n\nLimit reached _(3 games in 1 minute)_.\nTry again after _*${check.time}*_.`,
          ),
        };
      }

      return withLock("towers_wa", async () => {
        const dbData = (await global.db.get({ category: "ARCADE", id: "towers_sessions" })) || { sessions: {} };
        dbData.sessions ||= {};
        const sender = msg.sender;

        if (dbData.sessions[sender]) {
          const session = dbData.sessions[sender];
          const currentMult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
          const currentPending = Math.floor(session.entry * currentMult);
          const boardDisplay = TowersLogic.renderBoard(session.board, session.currentRow, false);

          const resumeMsg =
            `⚠️ *You already have an active climb running!*\n> _Reply with a door number to continue or type \`cashout\`._\n\n` +
            `*🏢 TOWERS [Multiplier: \`${currentMult.toFixed(2)}x\`] 🏢*\n> _Level : ${session.level}_\n\n` +
            `${boardDisplay}\n\n${TowersLogic.getMap(session.cols)}\n\n` +
            `*💰 Pending: ${currentPending} 💵*`;

          return { executed: false, metadata: await msg.reply(resumeMsg) };
        }

        const level = parseInt(args[0]);
        if (![1, 2, 3].includes(level)) {
          const helpText =
            `*Choose your Towers Level 🏢*\n\n` +
            `\`\`\`1:\`\`\` _500 💵 Entry | 4 Doors_\n` +
            `\`\`\`2:\`\`\` _2,500 💵 Entry | 3 Doors_\n` +
            `\`\`\`3:\`\`\` _10,000 💵 Entry | 2 Doors_\n\n` +
            `*e.g.: ${prefix + command} 2*\n> _Type \`${prefix + command} --info\` for instructions._`;
          return { executed: false, metadata: await msg.reply(helpText) };
        }

        const cfg = TowersLogic.config[level];
        const lvl = await Leveling.init(sender);
        if ((lvl.user.money || 0) < cfg.entry) {
          return {
            executed: false,
            metadata: await msg.reply(`⚠️ *Insufficient Funds!*\n\nYou need at least ${cfg.entry} 💵 to play Level ${level}.`),
          };
        }

        await lvl.addUserItems([{ amount: cfg.entry, id: "money", name: "money", update: "deduct", icon: "💵" }]);

        const newSession = {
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

        dbData.sessions[sender] = newSession;
        await global.db.create({ category: "ARCADE", id: "towers_sessions", data: dbData });

        const boardDisplay = TowersLogic.renderBoard(newSession.board, 0, false);
        const initialMsg =
          `*🏢 TOWERS [Multiplier: \`1.00x\`] 🏢*\n> _Level : ${level}_\n\n` +
          `${boardDisplay}\n\n${TowersLogic.getMap(cfg.cols)}\n\n` +
          `*💰 Pending: ${cfg.entry} 💵*\n> Reply with a door number or type *cashout*`;

        return { executed: true, metadata: await msg.reply(initialMsg), usePremiumCredit: 1 };
      });
    },
  ),

  cmd({ on: "text", platform: "WA" }, async (AnyaBotV3, msg) => {
    const text = msg.body?.trim();
    const isCashout = /^cashout$/i.test(text);
    const isMove = /^[1-4]$/.test(text);
    if (!isCashout && !isMove) return;

    return withLock("towers_wa", async () => {
      const dbData = await global.db.get({ category: "ARCADE", id: "towers_sessions" });
      if (!dbData?.sessions?.[msg.sender]) return;

      const session = dbData.sessions[msg.sender];
      if (session.chatId !== msg.chat) return;

      const lvl = await Leveling.init(msg.sender);

      if (isCashout) {
        if (session.currentRow === 0) {
          await msg.reply("⚠️ You haven't climbed any floors yet! Clear at least one floor before cashing out.");
          return;
        }
        const mult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
        const payout = Math.floor(session.entry * mult);
        await lvl.addUserItems([{ amount: payout, id: "money", name: "money", update: "add", icon: "💵" }]);

        delete dbData.sessions[msg.sender];
        await global.db.create({ category: "ARCADE", id: "towers_sessions", data: dbData });

        await msg.reply(`*💰 CASHOUT SUCCESSFUL!*\n\n*Multiplier:* \`${mult.toFixed(2)}x\`\n*Profit:* +${payout - session.entry} 💵\n\n*Total Payout:* ${payout} 💵`);
        return;
      }

      const moveChoice = parseInt(text);
      if (moveChoice < 1 || moveChoice > session.cols) {
        await msg.reply(`⚠️ Invalid door! Please pick a number between 1 and ${session.cols}.`);
        return;
      }

      const colIndex = moveChoice - 1;
      session.board[session.currentRow][colIndex].picked = true;

      if (session.board[session.currentRow][colIndex].type === "bomb") {
        const boardDisplay = TowersLogic.renderBoard(session.board, session.currentRow, true, colIndex);
        delete dbData.sessions[msg.sender];
        await global.db.create({ category: "ARCADE", id: "towers_sessions", data: dbData });

        await msg.reply(`\`\`\`💥💥 TOWER COLLAPSED! 💥💥\`\`\`\n\n*You hit a bomb! Game Over.*\n_You lost your ${session.entry} 💵 entry fee._\n\n*Autopsy:*\n${boardDisplay}`);
        return;
      }

      session.currentRow++;

      if (session.currentRow === session.rows) {
        const mult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
        const payout = Math.floor(session.entry * mult);
        const boxType = session.level >= 2 ? "epic" : "premium";

        await lvl.addExp(3000, { silent: true });
        await lvl.addUserItems([
          { amount: payout, id: "money", name: "money", update: "add", icon: "💵" },
          { amount: 1, id: `mysterybox_${boxType}`, name: `${boxType} mysterybox`, update: "add", icon: "🎁" },
        ]);

        const boardDisplay = TowersLogic.renderBoard(session.board, session.currentRow, true, -1);
        delete dbData.sessions[msg.sender];
        await global.db.create({ category: "ARCADE", id: "towers_sessions", data: dbData });

        await msg.reply(`*🏆 TOP FLOOR REACHED! 🏆*\n\n${boardDisplay}\n\n*You conquered the entire tower!*\n*Multiplier:* \`${mult.toFixed(2)}x\`\n\n*💰 MASSIVE REWARDS:*\n+ ${payout} 💵\n+ 3000 EXP\n🎁 + 1 ${boxType} Mysterybox`);
        return;
      }

      await global.db.create({ category: "ARCADE", id: "towers_sessions", data: dbData });

      const currentMult = TowersLogic.getMultiplier(session.cols, session.bombs, session.currentRow);
      const currentPending = Math.floor(session.entry * currentMult);
      const boardDisplay = TowersLogic.renderBoard(session.board, session.currentRow, false);

      const updatedMsg = `*🏢 TOWERS [Multiplier: \`${currentMult.toFixed(2)}x\`] 🏢*\n> _Level : ${session.level}_\n\n${boardDisplay}\n\n${TowersLogic.getMap(session.cols)}\n\n*💰 Pending: ${currentPending} 💵*\n> Reply with a door number or type *cashout*`;
      await msg.reply(updatedMsg);
    });
  }),
];
