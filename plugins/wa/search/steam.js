// "for:anya.v3:wa@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { downloadVerifiedImage } from "#services/search/index.js";
import { searchSteamStore } from "../../shared/search/steam.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/search/steam.core.js",
      path: "plugins/shared/search/steam.core.js",
    },
  ],
};

export default [
  cmd(
    {
      name: "steam",
      alias: ["steamsearch", "steamgame"],
      react: "🎮",
      category: "search",
      usage: "<game title | appId>",
      exp: 25,
      desc: "Search Steam Store games with USD pricing, discounts, platforms, and ratings.",
    },
    async (_AnyaBotV3, msg, { args, prefix, command }) => {
      const query = (args.join(" ").trim() || msg.quoted?.body || msg.quoted?.text || "").trim();
      if (!query) {
        return {
          executed: false,
          metadata: await msg.reply(`🎮 Provide a game name or Steam AppID!\n\n> Example: \`${prefix + command} Elden Ring\``),
        };
      }

      const waiting = await msg.reply(Cg.RESPONSE.wait);
      const res = await searchSteamStore(query, { limit: 5 });
      if (!res.ok) {
        return {
          executed: false,
          metadata: await msg.edit(`❎ ${res.error || "No Steam games found!"}`, { key: waiting?.key }),
        };
      }

      const d = res.topDetail;
      const lines = [
        `🎮 *STEAM STORE (USD)*`,
        "",
      ];

      if (d) {
        lines.push(
          `❖ *Title :* ${d.name}`,
          `❖ *App ID :* \`${d.appId}\``,
          `❖ *Price :* \`${d.priceText}\``,
          `❖ *Release :* ${d.releaseDate}`,
          `❖ *Platforms :* ${d.platforms}`,
          `❖ *Genres :* ${d.genres}`,
          ...(d.metacritic !== "N/A" ? [`❖ *Metacritic :* ⭐ \`${d.metacritic}\``] : []),
          ...(d.recommendations !== "N/A" ? [`❖ *Reviews :* 👍 \`${d.recommendations}\``] : []),
          `❖ *Developer :* ${d.developers}`,
          ...(d.publishers !== "N/A" && d.publishers !== d.developers ? [`❖ *Publisher :* ${d.publishers}`] : []),
          "",
          `📃 *About :*`,
          `> ${d.description}`,
          "",
          `🔗 *Store :* ${d.url}`,
        );
      }

      if (res.results.length > 1) {
        lines.push("", `*🔎 Other Matches:*`);
        res.results.slice(1, 5).forEach((item, idx) => {
          lines.push(`${idx + 2}. *${item.name}* — \`${item.priceText}\` _(\`${prefix}steam ${item.appId}\`)_`);
        });
      }

      lines.push("", `> ${Cg.FOOTER}`);
      const caption = lines.join("\n").trim();

      const banner = d?.headerImage ? await downloadVerifiedImage(d.headerImage) : null;
      if (banner?.buffer) {
        await msg.delete(waiting?.key).catch(() => {});
        return {
          executed: true,
          metadata: await msg.reply({ image: banner.buffer, caption }, { quoted: msg }),
        };
      }

      return {
        executed: true,
        metadata: await msg.edit(caption, { key: waiting?.key }),
      };
    },
  ),
];
