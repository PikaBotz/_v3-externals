// "for:anya.v3:tg@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import func from "#core/utilities.js";
import {
  H,
  resolveTargets,
  getTelegramGroupMembers,
  withSummoner,
  cbReplyParams,
} from "#tg/utils.js";
import {
  FUN_CHECK_COMMANDS,
  randomCharacterResult,
  randomPercent,
} from "../../shared/fun/checkgcfun.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/checkgcfun.core.js",
      path: "plugins/shared/fun/checkgcfun.core.js",
    },
  ],
};

const { b, code, quote, mention } = H;

async function pickRandomGroupTarget(telegram, chatId, groupDoc, fallbackSender) {
  const members = await getTelegramGroupMembers(telegram, chatId, { groupDoc });
  if (members.length > 0) {
    const picked = func.pickRandom(members);
    return { id: String(picked.id), name: picked.name || String(picked.id) };
  }
  return fallbackSender;
}

async function resolveTelegramTargets(msg, args, group) {
  const isRandom = /^(?:--random|random)$/i.test(String(args[0] || "").trim()) || /random/i.test(args.join(" "));
  if (isRandom) {
    const picked = await pickRandomGroupTarget(msg.telegram, msg.chat, group, {
      id: String(msg.sender),
      name: msg.pushName || String(msg.sender),
    });
    return { targets: [picked] };
  }

  const resolved = await resolveTargets(msg, args, { allowUnresolvedMention: true });
  return { targets: resolved };
}

function formatFunCheckHtml(name, react, targets) {
  const blocks = targets.map(
    (t) => `👤 ${t.id ? mention(t.id, t.name) : b(t.name)}\n${code(`Probability : ${randomPercent()}%`)}`,
  );
  return `${b(`${react} « ${name.toUpperCase()} » ${react}`)}\n\n${blocks.join("\n\n")}`;
}

function formatCharacterHtml(targets) {
  const blocks = targets.map((t) => {
    const c = randomCharacterResult();
    return (
      `👤 ${t.id ? mention(t.id, t.name) : b(t.name)}\n` +
      `${code(`Character : ${c.trait}`)}  •  ${c.icon} ${b(c.vibe)}`
    );
  });
  return `${b("🎭 « CHARACTER CHECK » 🎭")}\n\n${blocks.join("\n\n")}`;
}

export default [
  ...FUN_CHECK_COMMANDS.map(({ name, alias, react }) =>
    cmd(
      {
        name,
        alias: ["check" + name.split("check")[0], ...(alias || [])],
        react,
        category: "fun",
        platform: "TG",
        usage: "reply | @user | random",
        exp: 20,
        rule: 5,
        desc: `Check ${name.split("check")[0]} score of tagged/replied members.`,
      },
      async (_bot, msg, { args, group, prefix, command }) => {
        const { targets } = await resolveTelegramTargets(msg, args, group);
        if (!targets.length) {
          return {
            executed: false,
            metadata: await msg.html(
              `Tag or reply to a member!\n\n${quote(`Or use ${prefix + command} random for a random pick.`)}`,
            ),
          };
        }

        const cap = formatFunCheckHtml(name, react, targets);
        return {
          executed: true,
          metadata: await msg.reply(cap, {
            parse_mode: "HTML",
            reply_markup: {
              inline_keyboard: [[{ text: "🎲 Pick Random", callback_data: `ext:chk:${name}` }]],
            },
          }),
        };
      },
    ),
  ),

  cmd(
    {
      name: "charactercheck",
      alias: ["checkcharacter", "characheck", "checkchara"],
      react: "😶‍🌫️",
      category: "fun",
      platform: "TG",
      usage: "reply | @user | random",
      exp: 20,
      rule: 5,
      desc: "Check a group member's character trait from 200+ Positive, Chaotic & Neutral traits.",
    },
    async (_bot, msg, { args, group, prefix, command }) => {
      const { targets } = await resolveTelegramTargets(msg, args, group);
      if (!targets.length) {
        return {
          executed: false,
          metadata: await msg.html(
            `Tag or reply to a member!\n\n${quote(`Or use ${prefix + command} random for a random pick.`)}`,
          ),
        };
      }

      const cap = formatCharacterHtml(targets);
      return {
        executed: true,
        metadata: await msg.reply(cap, {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[{ text: "🎲 Pick Random", callback_data: "ext:chk:charactercheck" }]],
          },
        }),
      };
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || !data.startsWith("ext:chk:")) return;
    const chat = ctx.callbackQuery?.message?.chat;
    const chatId = chat?.id;
    if (chatId === undefined) return ctx.answerCbQuery().catch(() => null);
    if (!["group", "supergroup"].includes(chat?.type)) {
      return ctx.answerCbQuery("Group chat only!", { show_alert: true }).catch(() => null);
    }

    const checkName = data.slice("ext:chk:".length);
    await ctx.answerCbQuery("🎲 Picking a random member...").catch(() => null);

    const groupDoc = (await global.db.get({ category: "GROUP.TG", id: String(chatId) })) || null;
    const fallback = {
      id: String(ctx.from?.id || ""),
      name: [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(" ") || ctx.from?.username || "Member",
    };
    const picked = await pickRandomGroupTarget(ctx.telegram, chatId, groupDoc, fallback);

    let html;
    if (checkName === "charactercheck") {
      html = formatCharacterHtml([picked]);
    } else {
      const def = FUN_CHECK_COMMANDS.find((c) => c.name === checkName);
      if (!def) return;
      html = formatFunCheckHtml(def.name, def.react, [picked]);
    }

    await ctx.telegram
      .sendMessage(chatId, withSummoner(ctx.from, html), {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: "🎲 Pick Random", callback_data: `ext:chk:${checkName}` }]],
        },
        ...cbReplyParams(ctx),
      })
      .catch(() => {});
  }),
];
