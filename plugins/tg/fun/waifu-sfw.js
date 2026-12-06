// "for:anya.v3:tg@>=3.1.0"
import { cmd } from "#core/plugins.js";
import {
  b,
  code,
  esc,
  i,
  link,
  quote,
  withSummoner,
  cbReplyParams,
} from "#tg/utils.js";
import {
  WAIFU_SFW_CATEGORIES,
  fetchWaifuSfwImage,
  resolveWaifuCategory,
} from "#plugins/shared/fun/waifu-sfw.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/waifu-sfw.core.js",
      path: "plugins/shared/fun/waifu-sfw.core.js",
    },
  ],
};

function buildTgHubHtml(prefix = "/") {
  const lines = WAIFU_SFW_CATEGORIES.map((cat) => {
    const aliasText = cat.aliases.length
      ? ` ${i(`(${cat.aliases.map((a) => prefix + a).join(", ")})`)}`
      : "";
    return `• ${cat.emoji} ${code(`${prefix}${cat.cmdName}`)}${aliasText} — ${esc(cat.label)}`;
  });

  return (
    `🌸 ${b(`WAIFU SFW GALLERY (${WAIFU_SFW_CATEGORIES.length})`) }\n\n` +
    lines.join("\n") +
    `\n\n${quote(`Usage: ${prefix}waifu, ${prefix}neko, ${prefix}uniwaifu, or ${prefix}waifupic <type>`)}`
  );
}

function buildTgCaptionAndMarkup(category, res) {
  const lines = [`${category.emoji} ${b(`WAIFU SFW • ${category.label}`)}`];
  if (res.artist) lines.push(`🎨 ${b("Artist :")} ${esc(res.artist)}`);
  if (res.sourceUrl) lines.push(`🔗 ${b("Source :")} ${link("Original Artwork", res.sourceUrl)}`);

  const row = [{ text: `🔄 Next ${category.label}`, callback_data: `wsfw:next:${category.key}` }];
  if (res.sourceUrl) {
    row.push({ text: "🔗 Source", url: res.sourceUrl });
  }

  return {
    caption: lines.join("\n"),
    reply_markup: { inline_keyboard: [row] },
  };
}

async function sendTgWaifuCommand(msg, category) {
  try {
    const res = await fetchWaifuSfwImage(category);
    const { caption, reply_markup } = buildTgCaptionAndMarkup(category, res);
    const filename = `${category.key}.${res.ext || "jpg"}`;

    try {
      return {
        executed: true,
        metadata: await msg.reply({
          photo: res.buffer,
          filename,
          caption,
          parse_mode: "HTML",
          reply_markup,
        }),
      };
    } catch {
      // Fallback to document if Telegram rejects ultra-tall artwork dimensions for sendPhoto
      return {
        executed: true,
        metadata: await msg.reply({
          document: res.buffer,
          filename,
          caption,
          parse_mode: "HTML",
          reply_markup,
        }),
      };
    }
  } catch (err) {
    global.logIt?.warn?.(`TG Waifu SFW '${category.key}' failed: ${err?.message || err}`, { label: "[WAIFU]" });
    return {
      executed: false,
      metadata: await msg.html(`❌ ${b("Couldn't load SFW anime artwork right now. Please try again!")}`),
    };
  }
}

export default [
  cmd(
    {
      name: "waifupic",
      alias: ["waifupics", "waifusfw"],
      react: "🌸",
      category: "fun",
      platform: "TG",
      usage: "[category]",
      desc: "Browse or fetch high-res SFW anime waifu, neko, kitsune, husbando, maid, uniwaifu, shinobu & megumin art.",
      exp: 35,
    },
    async (_bot, msg, { args, prefix, command }) => {
      const sub = String(args[0] || "").trim().toLowerCase();
      if (!sub) {
        const quickRows = [];
        for (let idx = 0; idx < WAIFU_SFW_CATEGORIES.length; idx += 2) {
          const pair = WAIFU_SFW_CATEGORIES.slice(idx, idx + 2).map((c) => ({
            text: `${c.emoji} ${c.label}`,
            callback_data: `wsfw:next:${c.key}`,
          }));
          quickRows.push(pair);
        }
        return {
          executed: true,
          metadata: await msg.reply(buildTgHubHtml(prefix), {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: quickRows },
          }),
        };
      }

      const category = resolveWaifuCategory(sub);
      if (!category) {
        return {
          executed: false,
          metadata: await msg.html(
            `❌ ${b("Unknown SFW category")} ${code(sub)}.\n\n${quote(`Send ${prefix}${command} to see all ${WAIFU_SFW_CATEGORIES.length} categories.`)}`,
          ),
        };
      }

      return sendTgWaifuCommand(msg, category);
    },
  ),

  ...WAIFU_SFW_CATEGORIES.map((category) =>
    cmd(
      {
        name: category.cmdName,
        ...(category.aliases.length ? { alias: category.aliases } : {}),
        react: category.emoji,
        category: "fun",
        platform: "TG",
        desc: category.desc,
        exp: 35,
      },
      async (_bot, msg) => sendTgWaifuCommand(msg, category),
    ),
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || !data.startsWith("wsfw:next:")) return;
    const key = data.slice("wsfw:next:".length).trim();
    const category = resolveWaifuCategory(key);
    const chatId = ctx.callbackQuery?.message?.chat?.id;
    if (!category || chatId === undefined) {
      return ctx.answerCbQuery().catch(() => null);
    }

    await ctx.answerCbQuery(`${category.emoji} Fetching next ${category.label}...`).catch(() => null);

    try {
      const res = await fetchWaifuSfwImage(category);
      const { caption, reply_markup } = buildTgCaptionAndMarkup(category, res);
      const html = withSummoner(ctx.from, caption);
      const filename = `${category.key}.${res.ext || "jpg"}`;
      const extra = {
        caption: html,
        parse_mode: "HTML",
        reply_markup,
        ...cbReplyParams(ctx),
      };

      try {
        await ctx.telegram.sendPhoto(chatId, { source: res.buffer, filename }, extra);
      } catch {
        await ctx.telegram.sendDocument(chatId, { source: res.buffer, filename }, extra);
      }
    } catch {
      await ctx.telegram
        .sendMessage(chatId, withSummoner(ctx.from, `❌ ${b("Couldn't load SFW anime artwork right now. Try again!")}`), {
          parse_mode: "HTML",
          ...cbReplyParams(ctx),
        })
        .catch(() => {});
    }
  }),
];
