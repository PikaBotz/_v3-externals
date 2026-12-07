// "for:anya.v3:wa@>=3.1.0"
import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { gifUrlToWaMp4 } from "#services/reactions.js";
import {
  WAIFU_SFW_CATEGORIES,
  fetchWaifuSfwImage,
  gifFirstFrameToJpeg,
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

async function sendWaWaifuCard(msg, category) {
  try {
    const res = await fetchWaifuSfwImage(category, { convertWebpToJpeg: true });
    const captionLines = [
      // `${category.emoji} *WAIFU SFW • ${category.label}*`,
      // ...(res.artist ? [`🎨 *Artist :* ${res.artist}`] : []),
      // ...(res.sourceUrl ? [`🔗 *Source :* ${res.sourceUrl}`] : []),
      `_*Reply with a number below:*_`,
      `\`1️⃣\` Next ${category.label}`,
      "",
      `> _wsfw:${category.key}_`,
    ];
    const caption = captionLines.join("\n");

    if (res.isGif) {
      try {
        const { buffer: mp4Buffer } = await gifUrlToWaMp4(res.url);
        return {
          executed: true,
          metadata: await msg.reply({
            video: mp4Buffer,
            gifPlayback: true,
            mimetype: "video/mp4",
            caption,
          }),
        };
      } catch {
        const jpgBuffer = await gifFirstFrameToJpeg(res.buffer);
        return {
          executed: true,
          metadata: await msg.reply({
            image: jpgBuffer,
            mimetype: "image/jpeg",
            caption,
          }),
        };
      }
    }

    return {
      executed: true,
      metadata: await msg.reply({
        image: res.buffer,
        mimetype: res.mime,
        caption,
      }),
    };
  } catch (err) {
    global.logIt?.warn?.(`WA Waifu SFW '${category.key}' failed: ${err?.message || err}`, { label: "[WAIFU]" });
    return {
      executed: false,
      metadata: await msg.reply(Cg.RESPONSE.error),
    };
  }
}

export default [
  ...WAIFU_SFW_CATEGORIES.map((category) =>
    cmd(
      {
        name: category.cmdName,
        ...(category.aliases.length ? { alias: category.aliases } : {}),
        react: category.emoji,
        category: "fun",
        desc: category.desc,
        exp: 35,
      },
      async (_AnyaBotV3, msg) => sendWaWaifuCard(msg, category),
    ),
  ),

  // Self-contained `1` reply shortcut for "Next <Category>"
  cmd({ on: "text" }, async (_AnyaBotV3, msg) => {
    if (String(msg.body || "").trim() !== "1") return;
    if (!msg.quoted?.fromMe) return;
    const quotedText = String(msg.quoted.body || msg.quoted.text || "");
    const match = quotedText.match(/_wsfw:([a-z0-9_-]+)_/i);
    if (!match?.[1]) return;

    const category = resolveWaifuCategory(match[1]);
    if (!category) return;
    await sendWaWaifuCard(msg, category);
  }),
];
