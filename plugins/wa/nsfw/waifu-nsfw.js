// "for:anya.v3:wa@>=3.1.0"
import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { gifUrlToWaMp4 } from "#services/reactions.js";
import {
  WAIFU_NSFW_CATEGORIES,
  fetchWaifuNsfwImage,
  gifFirstFrameToJpeg,
  resolveWaifuNsfwCategory,
} from "#plugins/shared/nsfw/waifu-nsfw.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/nsfw/waifu-nsfw.core.js",
      path: "plugins/shared/nsfw/waifu-nsfw.core.js",
    },
  ],
};

async function checkWaNsfwAllowed(msg, groupDoc, prefix = ".") {
  if (!msg.isGroup) return { ok: true };

  const group =
    groupDoc ||
    (await global.db.get({ category: "GROUP.WA", id: msg.chatNum })) ||
    {};

  const nsfwEnabled = Boolean(group.nsfw || group.allowNsfw);
  if (group.antiNsfw || !nsfwEnabled) {
    return {
      ok: false,
      reason: `${Cg.RESPONSE.nsfwDisabled}\n\n> _Admins can enable it using \`${prefix}nsfw on\`._`,
    };
  }

  return { ok: true };
}

async function sendWaNsfwCard(msg, category, groupDoc, prefix = ".") {
  const gate = await checkWaNsfwAllowed(msg, groupDoc, prefix);
  if (!gate.ok) {
    return {
      executed: false,
      metadata: await msg.reply(gate.reason),
    };
  }

  try {
    const res = await fetchWaifuNsfwImage(category, { allowGif: true, convertWebpToJpeg: true });
    const captionLines = [
      // `${category.emoji} *WAIFU NSFW • ${category.label}*`,
      // ...(res.artist ? [`🎨 *Artist :* ${res.artist}`] : []),
      // ...(res.sourceUrl ? [`🔗 *Source :* ${res.sourceUrl}`] : []),
      `_*Reply with a number below:*_`,
      `\`1️⃣\` Next ${category.label}`,
      "",
      `> _wnsfw:${category.key}_`,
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
    global.logIt?.warn?.(`WA Waifu NSFW '${category.key}' failed: ${err?.message || err}`, { label: "[WAIFU-NSFW]" });
    return {
      executed: false,
      metadata: await msg.reply(Cg.RESPONSE.error),
    };
  }
}

export default [
  ...WAIFU_NSFW_CATEGORIES.map((category) =>
    cmd(
      {
        name: category.cmdName,
        ...(category.aliases.length ? { alias: category.aliases } : {}),
        react: category.emoji,
        category: "nsfw",
        desc: category.desc,
        exp: 35,
      },
      async (_AnyaBotV3, msg, { group, prefix }) => sendWaNsfwCard(msg, category, group, prefix),
    ),
  ),

  // Self-contained `1` reply shortcut for "Next <Category>" (enforces group nsfw & antiNsfw)
  cmd({ on: "text" }, async (_AnyaBotV3, msg, { group }) => {
    if (String(msg.body || "").trim() !== "1") return;
    if (!msg.quoted?.fromMe) return;
    const quotedText = String(msg.quoted.body || msg.quoted.text || "");
    const match = quotedText.match(/_wnsfw:([a-z0-9_-]+)_/i);
    if (!match?.[1]) return;

    const category = resolveWaifuNsfwCategory(match[1]);
    if (!category) return;
    await sendWaNsfwCard(msg, category, group);
  }),
];
