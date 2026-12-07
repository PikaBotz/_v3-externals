// "for:anya.v3:wa@>=3.1.0"
import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import {
  decodeTikPornSpec,
  encodeTikPornSpec,
  fetchTikPornClip,
  parseTikPornArgs,
} from "#plugins/shared/downloader/tik-porn.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/downloader/tik-porn.core.js",
      path: "plugins/shared/downloader/tik-porn.core.js",
    },
  ],
};

async function checkWaNsfwAllowed(msg, groupDoc, prefix = "/") {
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

async function sendWaTikPornClip(msg, opts, groupDoc, prefix = "/") {
  const gate = await checkWaNsfwAllowed(msg, groupDoc, prefix);
  if (!gate.ok) {
    return {
      executed: false,
      metadata: await msg.reply(gate.reason),
    };
  }

  try {
    const clip = await fetchTikPornClip(opts);
    const spec = encodeTikPornSpec(opts);
    const captionLines = [
      // ...(clip.title ? [`🔞 *${clip.title}*`] : []),
      // ...(clip.creator ? [`👤 *Creator :* ${clip.creator}`] : []),
      // ...(clip.size && clip.size !== "Unknown" ? [`📦 *Size :* ${clip.size}`] : []),
      `_*Reply with a number below:*_`,
      `\`1️⃣\` Next`,
      "",
      `> _tp:${spec}_`,
    ];

    return {
      executed: true,
      metadata: await msg.reply({
        video: clip.buffer,
        mimetype: "video/mp4",
        caption: captionLines.join("\n"),
      }),
    };
  } catch (err) {
    global.logIt?.warn?.(`WA TikPorn failed: ${err?.message || err}`, { label: "[TIKPORN]" });
    return {
      executed: false,
      metadata: await msg.reply(Cg.RESPONSE.error),
    };
  }
}

export default [
  cmd(
    {
      name: "tikporn",
      alias: ["tikp", "tp"],
      react: "🔞",
      category: "nsfw",
      usage: "[query | #tag | --action <slug>] [--hd]",
      desc: "Fetch random 18+ short videos from Tik.Porn (optional search, #tag, --action, or --hd).",
      exp: 35,
    },
    async (_AnyaBotV3, msg, { args, group, prefix }) => {
      const opts = parseTikPornArgs(args);
      return sendWaTikPornClip(msg, opts, group, prefix);
    },
  ),

  // Self-contained `1` reply shortcut for "Next" (enforces group nsfw & antiNsfw)
  cmd({ on: "text" }, async (_AnyaBotV3, msg, { group }) => {
    if (String(msg.body || "").trim() !== "1") return;
    if (!msg.quoted?.fromMe) return;
    const quotedText = String(msg.quoted.body || msg.quoted.text || "");
    const match = quotedText.match(/_tp:([^_\n]+)_/i);
    if (!match?.[1]) return;

    const opts = decodeTikPornSpec(match[1]);
    await sendWaTikPornClip(msg, opts, group);
  }),
];
