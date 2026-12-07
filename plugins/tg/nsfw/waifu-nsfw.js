// "for:anya.v3:tg@>=3.1.0"
import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import {
  esc,
  quote,
  summonedBy,
  withSummoner,
  cbReplyParams,
} from "#tg/utils.js";
import {
  WAIFU_NSFW_CATEGORIES,
  fetchWaifuNsfwImage,
  resolveWaifuNsfwCategory,
} from "#plugins/shared/nsfw/waifu-nsfw.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/nsfw/waifu-nsfw.core.js",
      path: "plugins/shared/nsfw/waifu-nsfw.core.js",
    },
  ],
};

function buildTgNsfwCaptionAndMarkup(category, _res) {
  const lines = [
    // `${category.emoji} WAIFU NSFW • ${category.label}`,
    // ...(_res?.artist ? [`🎨 Artist : ${_res.artist}`] : []),
    // ...(_res?.sourceUrl ? [`🔗 Source : ${_res.sourceUrl}`] : []),
  ];

  const row = [{ text: `🔄 Next ${category.label}`, callback_data: `wnsfw:next:${category.key}` }];
  return {
    caption: lines.join("\n"),
    reply_markup: { inline_keyboard: [row] },
  };
}

async function checkTgNsfwAllowed(isGroup, chatId, groupDoc, prefix = "/") {
  if (!isGroup) return { ok: true };

  const group =
    groupDoc ||
    (await global.db.get({ category: "GROUP.TG", id: String(chatId) })) ||
    {};

  const nsfwEnabled = Boolean(group.nsfw || group.allowNsfw);
  if (group.antiNsfw || !nsfwEnabled) {
    return {
      ok: false,
      html: `${esc(Cg.RESPONSE.nsfwDisabled)}\n\n${quote(`Admins can enable it using ${prefix}nsfw on.`)}`,
    };
  }

  return { ok: true };
}

async function sendTgNsfwCommand(msg, category, groupDoc, prefix = "/") {
  const gate = await checkTgNsfwAllowed(msg.isGroup, msg.chatNum || msg.chat, groupDoc, prefix);
  if (!gate.ok) {
    return {
      executed: false,
      metadata: await msg.html(gate.html),
    };
  }

  try {
    const res = await fetchWaifuNsfwImage(category, { allowGif: true });
    const { caption, reply_markup } = buildTgNsfwCaptionAndMarkup(category, res);
    const filename = `${category.key}.${res.ext || "jpg"}`;
    const basePayload = {
      filename,
      ...(caption ? { caption, parse_mode: "HTML" } : {}),
      reply_markup,
    };

    if (res.isGif) {
      return {
        executed: true,
        metadata: await msg.reply({ animation: res.buffer, ...basePayload }, { has_spoiler: true }),
      };
    }

    try {
      return {
        executed: true,
        metadata: await msg.reply({ photo: res.buffer, ...basePayload }, { has_spoiler: true }),
      };
    } catch {
      return {
        executed: true,
        metadata: await msg.reply({ document: res.buffer, ...basePayload }),
      };
    }
  } catch (err) {
    global.logIt?.warn?.(`TG Waifu NSFW '${category.key}' failed: ${err?.message || err}`, { label: "[WAIFU-NSFW]" });
    return {
      executed: false,
      metadata: await msg.html(esc(Cg.RESPONSE.error)),
    };
  }
}

export default [
  ...WAIFU_NSFW_CATEGORIES.map((category) =>
    cmd(
      {
        name: category.cmdName,
        ...(category.aliases.length ? { alias: category.aliases } : {}),
        react: category.emoji,
        category: "nsfw",
        platform: "TG",
        desc: category.desc,
        exp: 35,
      },
      async (_bot, msg, { group, prefix }) => sendTgNsfwCommand(msg, category, group, prefix),
    ),
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || !data.startsWith("wnsfw:next:")) return;
    const key = data.slice("wnsfw:next:".length).trim();
    const category = resolveWaifuNsfwCategory(key);
    const chat = ctx.callbackQuery?.message?.chat;
    const chatId = chat?.id;
    if (!category || chatId === undefined) {
      return ctx.answerCbQuery().catch(() => null);
    }

    const isGroup = chat?.type === "group" || chat?.type === "supergroup";
    const gate = await checkTgNsfwAllowed(isGroup, chatId, null, "/");
    if (!gate.ok) {
      return ctx.answerCbQuery(Cg.RESPONSE.nsfwDisabled, { show_alert: true }).catch(() => null);
    }

    await ctx.answerCbQuery(`${category.emoji} Fetching next ${category.label}...`).catch(() => null);

    try {
      const res = await fetchWaifuNsfwImage(category, { allowGif: true });
      const { caption, reply_markup } = buildTgNsfwCaptionAndMarkup(category, res);
      const html = caption ? withSummoner(ctx.from, caption) : summonedBy(ctx.from);
      const filename = `${category.key}.${res.ext || "jpg"}`;
      const extra = {
        ...(html ? { caption: html, parse_mode: "HTML" } : {}),
        reply_markup,
        has_spoiler: true,
        ...cbReplyParams(ctx),
      };

      if (res.isGif) {
        await ctx.telegram.sendAnimation(chatId, { source: res.buffer, filename }, extra);
        return;
      }

      try {
        await ctx.telegram.sendPhoto(chatId, { source: res.buffer, filename }, extra);
      } catch {
        const { has_spoiler: _omit, ...docExtra } = extra;
        await ctx.telegram.sendDocument(chatId, { source: res.buffer, filename }, docExtra);
      }
    } catch {
      await ctx.telegram
        .sendMessage(chatId, withSummoner(ctx.from, esc(Cg.RESPONSE.error)), {
          parse_mode: "HTML",
          ...cbReplyParams(ctx),
        })
        .catch(() => {});
    }
  }),
];
