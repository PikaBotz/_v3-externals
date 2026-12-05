// "for:anya.v3:tg@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { H, withSummoner, cbReplyParams } from "#tg/utils.js";
import { fetchRandomQuote } from "../../shared/fun/quote.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/quote.core.js",
      path: "plugins/shared/fun/quote.core.js",
    },
  ],
};

const { b, i, quote, esc } = H;

const QUOTE_MARKUP = {
  inline_keyboard: [[{ text: "🗣️ Next Quote", callback_data: "ext:quote:next" }]],
};

function formatQuoteHtml(q) {
  return [
    `👤 ${b(q.author)}`,
    "",
    quote(`"${q.body}"`),
    "",
    i(Cg.FOOTER),
  ].join("\n");
}

export default [
  cmd(
    {
      name: "quote",
      alias: ["quotes", "qotd"],
      react: "🗣️",
      category: "fun",
      platform: "TG",
      exp: 20,
      desc: "Get an inspiring quote of the day.",
    },
    async (_bot, msg) => {
      const q = await fetchRandomQuote();
      return {
        executed: true,
        metadata: await msg.reply(formatQuoteHtml(q), {
          parse_mode: "HTML",
          reply_markup: QUOTE_MARKUP,
        }),
      };
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (data !== "ext:quote:next") return;
    const cbMsg = ctx.callbackQuery?.message;
    const chatId = cbMsg?.chat?.id;
    const msgId = cbMsg?.message_id;
    if (chatId === undefined) return ctx.answerCbQuery().catch(() => null);
    await ctx.answerCbQuery("🗣️ Fetching next quote...").catch(() => null);

    const q = await fetchRandomQuote({ excludeBody: cbMsg?.text || "" });
    const nextHtml = formatQuoteHtml(q);

    if (msgId !== undefined) {
      await ctx.telegram
        .editMessageText(chatId, msgId, undefined, nextHtml, {
          parse_mode: "HTML",
          reply_markup: QUOTE_MARKUP,
        })
        .catch(async (err) => {
          if (/message is not modified/i.test(String(err?.message || err))) return;
          await ctx.telegram
            .sendMessage(chatId, withSummoner(ctx.from, nextHtml), {
              parse_mode: "HTML",
              reply_markup: QUOTE_MARKUP,
              ...cbReplyParams(ctx),
            })
            .catch(() => {});
        });
      return;
    }

    await ctx.telegram
      .sendMessage(chatId, withSummoner(ctx.from, nextHtml), {
        parse_mode: "HTML",
        reply_markup: QUOTE_MARKUP,
        ...cbReplyParams(ctx),
      })
      .catch(() => {});
  }),
];
