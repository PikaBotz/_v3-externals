// "for:anya.v3:wa@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { fetchRandomQuote } from "../../shared/fun/quote.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/quote.core.js",
      path: "plugins/shared/fun/quote.core.js",
    },
  ],
};

export default [
  cmd(
    {
      name: "quote",
      alias: ["quotes", "qotd"],
      react: "🗣️",
      category: "fun",
      exp: 20,
      desc: "Get an inspiring quote of the day.",
    },
    async (_AnyaBotV3, msg) => {
      const q = await fetchRandomQuote();
      const text = [
        `*👤 ${q.author}*`,
        "",
        `_"${q.body}"_`,
        "",
        `> ${Cg.FOOTER}`,
      ].join("\n");
      return { executed: true, metadata: await msg.reply(text) };
    },
  ),
];
