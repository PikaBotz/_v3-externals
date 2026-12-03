// "for:anya.v3:tg@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { H } from "#tg/utils.js";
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

const { b, i, quote, link, esc } = H;

export default [
  cmd(
    {
      name: "tikporn",
      alias: ["tiktokporn", "porntik", "tporn", "pornt"],
      category: "nsfw",
      platform: "TG",
      desc: "Get TikTok-size short NSFW videos.",
      react: "😋",
      premium: true,
      exp: 40,
    },
    async (_bot, msg, { group }) => {
      if (msg.isGroup && !group?.nsfw) {
        return {
          executed: false,
          metadata: await msg.wa(Cg.RESPONSE.nsfwDisabled),
        };
      }

      const waiting = await msg.wa(Cg.RESPONSE.wait);
      try {
        const randomVideo = await getTikPornVideos({ page: "random", limit: 1 });
        if (!randomVideo?.length || !randomVideo[0]?.url) {
          await msg.edit(`❌ ${b("Could not fetch a video right now. Please try again.")}`, {
            message_id: waiting.message_id,
            parse_mode: "HTML",
          }).catch(() => {});
          return { executed: false, metadata: waiting };
        }

        const item = randomVideo[0];
        const caption = quote(`Size: ${item.size || "Unknown"}`);

        let metadata;
        try {
          metadata = await msg.reply({
            video: { url: item.url },
            caption,
            parse_mode: "HTML",
          });
        } catch {
          // Fallback if Telegram cannot directly stream the upstream URL
          metadata = await msg.html(
            `🎬 ${b("TikPorn Video")}\n${caption}\n\n🔗 ${link("Open Video", item.url)}`,
          );
        }

        await msg.delete(waiting).catch(() => {});
        return { executed: true, metadata, usePremiumCredit: 1 };
      } catch (err) {
        await msg.edit(`❌ ${b("Failed to send video:")} ${i(esc(err?.message || String(err)))}`, {
          message_id: waiting.message_id,
          parse_mode: "HTML",
        }).catch(() => {});
        return { executed: false };
      }
    },
  ),
];
