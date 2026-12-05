// "for:anya.v3:tg@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { H, withSummoner, cbReplyParams } from "#tg/utils.js";
import { SHAYARI_CATEGORIES, fetchShayari } from "../../shared/fun/shayari.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/shayari.core.js",
      path: "plugins/shared/fun/shayari.core.js",
    },
  ],
};

const { b, i, code, quote, esc } = H;

function buildShayariPickerView() {
  const text = [
    `🖋️ ${b("SHAYARI CATEGORIES")}`,
    "",
    i("Tap a mood below to get a Shayari:"),
  ].join("\n");
  const rows = [];
  for (let idx = 0; idx < SHAYARI_CATEGORIES.length; idx += 2) {
    rows.push(
      SHAYARI_CATEGORIES.slice(idx, idx + 2).map((c) => ({
        text: `${c.icon} ${c.label}`,
        callback_data: `ext:sh:${c.id}`,
      })),
    );
  }
  rows.push([{ text: "🎲 Random Shayari", callback_data: "ext:sh:random" }]);
  return { text, markup: { inline_keyboard: rows } };
}

function buildShayariCardView(res) {
  const text = [
    `${res.meta.icon} ${b(`${res.meta.label.toUpperCase()} SHAYARI`)}  ${code(res.type)}`,
    "",
    `❖ ${b(res.title)}`,
    "",
    quote(res.lines),
    "",
    i(Cg.FOOTER),
  ].join("\n");
  const markup = {
    inline_keyboard: [[
      { text: `🔄 Another ${res.meta.label}`, callback_data: `ext:sh:${res.type}` },
      { text: "📂 Categories", callback_data: "ext:sh:menu" },
    ]],
  };
  return { text, markup };
}

export default [
  cmd(
    {
      name: "shayari",
      alias: ["shayar", "shyari"],
      react: "🖋️",
      category: "fun",
      platform: "TG",
      usage: "[love|sad|pyar|dosti|dard|hindi-jokes|random]",
      exp: 25,
      desc: "Get Hindi Shayari & jokes by mood category with inline buttons.",
    },
    async (_bot, msg, { args, prefix, command }) => {
      const arg0 = String(args[0] || "").trim().toLowerCase();
      if (!arg0) {
        const picker = buildShayariPickerView();
        return {
          executed: false,
          metadata: await msg.reply(picker.text, { parse_mode: "HTML", reply_markup: picker.markup }),
        };
      }

      const res = await fetchShayari(arg0);
      if (!res.ok) {
        return {
          executed: false,
          metadata: await msg.html(`❎ ${esc(res.error)}\n\n${quote(`Example: ${prefix + command} love`)}`),
        };
      }

      const card = buildShayariCardView(res);
      return {
        executed: true,
        metadata: await msg.reply(card.text, { parse_mode: "HTML", reply_markup: card.markup }),
      };
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || !data.startsWith("ext:sh:")) return;
    const chatId = ctx.callbackQuery?.message?.chat?.id;
    const msgId = ctx.callbackQuery?.message?.message_id;
    if (chatId === undefined) return ctx.answerCbQuery().catch(() => null);

    const targetType = data.slice("ext:sh:".length);
    if (targetType === "menu") {
      await ctx.answerCbQuery().catch(() => null);
      const picker = buildShayariPickerView();
      if (msgId !== undefined) {
        await ctx.telegram
          .editMessageText(chatId, msgId, undefined, picker.text, {
            parse_mode: "HTML",
            reply_markup: picker.markup,
          })
          .catch(() => {});
      }
      return;
    }

    await ctx.answerCbQuery("🖋️ Fetching Shayari...").catch(() => null);
    const prevText = String(ctx.callbackQuery?.message?.text || "");
    const res = await fetchShayari(targetType, { excludeText: prevText });
    if (!res.ok) return;
    const card = buildShayariCardView(res);
    if (msgId !== undefined) {
      await ctx.telegram
        .editMessageText(chatId, msgId, undefined, card.text, {
          parse_mode: "HTML",
          reply_markup: card.markup,
        })
        .catch(async (err) => {
          if (/message is not modified/i.test(String(err?.message || err))) return;
          await ctx.telegram
            .sendMessage(chatId, withSummoner(ctx.from, card.text), {
              parse_mode: "HTML",
              reply_markup: card.markup,
              ...cbReplyParams(ctx),
            })
            .catch(() => {});
        });
    }
  }),
];
