// "for:anya.v3:wa@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { SHAYARI_CATEGORIES, fetchShayari } from "../../shared/fun/shayari.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/shayari.core.js",
      path: "plugins/shared/fun/shayari.core.js",
    },
  ],
};

export default [
  cmd(
    {
      name: "shayari",
      alias: ["shayar", "shyari"],
      react: "🖋️",
      category: "fun",
      usage: "[love|sad|pyar|dosti|dard|hindi-jokes|random]",
      exp: 25,
      desc: "Get Hindi Shayari & jokes by mood category.",
    },
    async (_AnyaBotV3, msg, { args, prefix, command }) => {
      const arg0 = String(args[0] || "").trim().toLowerCase();
      if (!arg0) {
        const picker = [
          `🖋️ *SHAYARI CATEGORIES*`,
          "",
          ...SHAYARI_CATEGORIES.map((c) => `• ${c.icon} *${c.label}* — \`${prefix + command} ${c.id}\``),
          `• 🎲 *Random* — \`${prefix + command} random\``,
          "",
          `> ${Cg.FOOTER}`,
        ].join("\n");
        return { executed: false, metadata: await msg.reply(picker) };
      }

      const res = await fetchShayari(arg0);
      if (!res.ok) {
        return {
          executed: false,
          metadata: await msg.reply(`❎ ${res.error}\n\n> Example: \`${prefix + command} love\``),
        };
      }

      const card = [
        `${res.meta.icon} *${res.meta.label.toUpperCase()} SHAYARI*`,
        "",
        `❖ *${res.title}*`,
        "",
        res.lines,
        "",
        `> ${Cg.FOOTER}`,
      ].join("\n");

      return { executed: true, metadata: await msg.reply(card) };
    },
  ),
];
