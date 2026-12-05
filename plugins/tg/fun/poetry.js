// "for:anya.v3:tg@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { H, withSummoner, cbReplyParams } from "#tg/utils.js";
import { searchPoetry } from "../../shared/fun/poetry.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/poetry.core.js",
      path: "plugins/shared/fun/poetry.core.js",
    },
  ],
};

const { b, i, quote, esc } = H;

function buildPoetryView(res) {
  const lines = [
    `📜 ${b("POETRY")}`,
    "",
    `❖ ${b(res.title)}`,
    `✍️ ${i(`by ${res.author}`)}`,
    "",
    quote(res.poem),
    "",
    i(Cg.FOOTER),
  ];
  const row = [{ text: "🔄 Random Poem", callback_data: "ext:poem:rand" }];
  if (res.url) row.push({ text: "🌐 Read Online", url: res.url });
  return {
    text: lines.join("\n").trim(),
    markup: { inline_keyboard: [row] },
  };
}

export default [
  cmd(
    {
      name: "poetry",
      alias: ["poem", "poems"],
      react: "📜",
      category: "fun",
      platform: "TG",
      usage: "[title | author]",
      exp: 25,
      desc: "Get a random classic poem or search poetry by title/author.",
    },
    async (_bot, msg, { args }) => {
      const query = args.join(" ").trim();
      const res = await searchPoetry(query);
      if (!res.ok) {
        return { executed: false, metadata: await msg.html(`❎ ${esc(res.error)}`) };
      }

      const view = buildPoetryView(res);
      return {
        executed: true,
        metadata: await msg.reply(view.text, {
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: view.markup,
        }),
      };
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (data !== "ext:poem:rand") return;
    const chatId = ctx.callbackQuery?.message?.chat?.id;
    if (chatId === undefined) return ctx.answerCbQuery().catch(() => null);
    await ctx.answerCbQuery("📜 Fetching a random poem...").catch(() => null);

    const res = await searchPoetry("");
    if (!res.ok) return;
    const view = buildPoetryView(res);
    await ctx.telegram
      .sendMessage(chatId, withSummoner(ctx.from, view.text), {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        reply_markup: view.markup,
        ...cbReplyParams(ctx),
      })
      .catch(() => {});
  }),
];
