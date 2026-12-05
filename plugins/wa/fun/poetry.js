// "for:anya.v3:wa@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { searchPoetry } from "../../shared/fun/poetry.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/poetry.core.js",
      path: "plugins/shared/fun/poetry.core.js",
    },
  ],
};

export default [
  cmd(
    {
      name: "poetry",
      alias: ["poem", "poems"],
      react: "📜",
      category: "fun",
      usage: "[title | author]",
      exp: 25,
      desc: "Get a random classic poem or search poetry by title/author.",
    },
    async (_AnyaBotV3, msg, { args }) => {
      const query = args.join(" ").trim();
      const res = await searchPoetry(query);
      if (!res.ok) {
        return { executed: false, metadata: await msg.reply(`❎ ${res.error}`) };
      }

      const text = [
        `📜 *POETRY*`,
        "",
        `❖ *Title :* ${res.title}`,
        `❖ *Poet :* _${res.author}_`,
        "",
        res.poem,
        ...(res.url ? ["", `🔗 ${res.url}`] : []),
        "",
        `> ${Cg.FOOTER}`,
      ].join("\n");

      return { executed: true, metadata: await msg.reply(text) };
    },
  ),
];
