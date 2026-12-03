// "for:anya.v3:wa@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { getTikPornVideos } from "../../shared/downloader/tik-porn.core.js";

export const install = {
  module: "tik-porn-package-v2",
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/downloader/tik-porn.core.js",
      path: "plugins/shared/downloader/tik-porn.core.js",
      force: true,
    },
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/downloader/tik-porn.scrape.py",
      path: "plugins/shared/downloader/tik-porn.scrape.py",
      force: true,
    },
  ],
};

export default [
  cmd(
    {
      name: "tikporn",
      alias: ["tiktokporn", "porntik", "tporn", "pornt"],
      category: "nsfw",
      desc: "Get TikTok-size short NSFW videos.",
      react: "😋",
      premium: true,
      exp: 40,
    },
    async (_c, msg, { group }) => {
      if (msg.isGroup && !group?.nsfw) {
        return {
          executed: false,
          metadata: await msg.reply(Cg.RESPONSE.nsfwDisabled),
        };
      }

      const { key } = await msg.reply(Cg.RESPONSE.wait);
      try {
        const randomVideo = await getTikPornVideos({ page: "random", limit: 1 });
        if (!randomVideo?.length || !randomVideo[0]?.url) {
          return {
            executed: false,
            metadata: await msg.edit("❌ *Could not fetch a video right now. Please try again.*", { key }),
          };
        }

        const metadata = await msg.reply({
          video: { url: randomVideo[0].url },
          caption: `> _Size: ${randomVideo[0].size || "Unknown"}_`,
        });
        await msg.delete(key).catch(() => {});
        return { executed: true, metadata, usePremiumCredit: 1 };
      } catch (err) {
        await msg.edit(`❌ *Failed to send video:* _${err?.message || err}_`, { key }).catch(() => {});
        return { executed: false };
      }
    },
  ),
];
