// "for:anya.v3:tg@>=3.1.0"
import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import {
  esc,
  quote,
  summonedBy,
  withSummoner,
  cbReplyParams,
} from "#tg/utils.js";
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

// Telegram callback_data is strictly capped at 64 bytes — cache longer query specs cleanly
const specCallbackCache = new Map();
let specSeq = 0;

function encodeNextCallback(opts) {
  const spec = encodeTikPornSpec(opts);
  const direct = `tp:n:${spec}`;
  if (Buffer.byteLength(direct, "utf8") <= 64) return direct;
  const token = (++specSeq).toString(36);
  specCallbackCache.set(token, spec);
  if (specCallbackCache.size > 500) {
    const oldest = specCallbackCache.keys().next().value;
    if (oldest !== undefined) specCallbackCache.delete(oldest);
  }
  return `tp:t:${token}`;
}

function decodeNextCallback(data) {
  if (data.startsWith("tp:n:")) return decodeTikPornSpec(data.slice(5));
  if (data.startsWith("tp:t:")) {
    const spec = specCallbackCache.get(data.slice(5).trim());
    return spec ? decodeTikPornSpec(spec) : null;
  }
  return null;
}

function multipartCbReplyParams(ctx) {
  const params = cbReplyParams(ctx);
  if (params.reply_parameters && typeof params.reply_parameters === "object") {
    return { reply_parameters: JSON.stringify(params.reply_parameters) };
  }
  return params;
}

async function checkTgNsfwAllowed(isGroup, chatId, groupDoc, prefix = "/") {
  if (!isGroup) return { ok: true };

  const group =
    groupDoc ||
    (await global.db.get({ category: "GROUP.TG", id: String(chatId) })) ||
    {};

  const nsfwEnabled = Boolean(group.nsfw || group.allowNsfw);
  if (group.antiNsfw || !nsfwEnabled) {
    return {
      ok: false,
      html: `${esc(Cg.RESPONSE.nsfwDisabled)}\n\n${quote(`Admins can enable it using ${prefix}nsfw on.`)}`,
    };
  }

  return { ok: true };
}

function buildTgCaptionAndMarkup(opts, _clip) {
  const lines = [
    // ...(_clip?.title ? [`🔞 ${esc(_clip.title)}`] : []),
    // ...(_clip?.creator ? [`👤 Creator : ${esc(_clip.creator)}`] : []),
    // ...(_clip?.size && _clip.size !== "Unknown" ? [`📦 Size : ${esc(_clip.size)}`] : []),
  ];
  const reply_markup = {
    inline_keyboard: [[{ text: "🔄 Next", callback_data: encodeNextCallback(opts) }]],
  };
  return { caption: lines.join("\n"), reply_markup };
}

async function sendTgTikPornCommand(msg, opts, groupDoc, prefix = "/") {
  const gate = await checkTgNsfwAllowed(msg.isGroup, msg.chatNum || msg.chat, groupDoc, prefix);
  if (!gate.ok) {
    return {
      executed: false,
      metadata: await msg.html(gate.html),
    };
  }

  try {
    const clip = await fetchTikPornClip(opts);
    const { caption, reply_markup } = buildTgCaptionAndMarkup(opts, clip);
    const filename = `tikporn_${clip.id || Date.now()}.mp4`;
    const basePayload = {
      filename,
      ...(caption ? { caption, parse_mode: "HTML" } : {}),
      reply_markup,
    };

    try {
      return {
        executed: true,
        metadata: await msg.reply(
          { video: clip.buffer, ...basePayload },
          {
            has_spoiler: true,
            supports_streaming: true,
            ...(clip.duration > 0 ? { duration: Math.round(clip.duration) } : {}),
          },
        ),
      };
    } catch {
      return {
        executed: true,
        metadata: await msg.reply({ document: clip.buffer, ...basePayload }),
      };
    }
  } catch (err) {
    global.logIt?.warn?.(`TG TikPorn failed: ${err?.message || err}`, { label: "[TIKPORN]" });
    return {
      executed: false,
      metadata: await msg.html(esc(Cg.RESPONSE.error)),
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
      platform: "TG",
      usage: "[query | #tag | --action <slug>] [--hd]",
      desc: "Fetch random 18+ short videos from Tik.Porn (spoiler-blurred; optional search, #tag, --action, or --hd).",
      exp: 35,
    },
    async (_bot, msg, { args, group, prefix }) => {
      const opts = parseTikPornArgs(args);
      return sendTgTikPornCommand(msg, opts, group, prefix);
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || (!data.startsWith("tp:n:") && !data.startsWith("tp:t:"))) return;
    const opts = decodeNextCallback(data);
    const chat = ctx.callbackQuery?.message?.chat;
    const chatId = chat?.id;
    if (!opts || chatId === undefined) {
      return ctx.answerCbQuery().catch(() => null);
    }

    const isGroup = chat?.type === "group" || chat?.type === "supergroup";
    const gate = await checkTgNsfwAllowed(isGroup, chatId, null, "/");
    if (!gate.ok) {
      return ctx.answerCbQuery(Cg.RESPONSE.nsfwDisabled, { show_alert: true }).catch(() => null);
    }

    await ctx.answerCbQuery("🔞 Fetching next clip...").catch(() => null);

    try {
      const clip = await fetchTikPornClip(opts);
      const { caption, reply_markup } = buildTgCaptionAndMarkup(opts, clip);
      const html = caption ? withSummoner(ctx.from, caption) : summonedBy(ctx.from);
      const filename = `tikporn_${clip.id || Date.now()}.mp4`;
      const extra = {
        ...(html ? { caption: html, parse_mode: "HTML" } : {}),
        reply_markup,
        has_spoiler: true,
        supports_streaming: true,
        ...(clip.duration > 0 ? { duration: Math.round(clip.duration) } : {}),
        ...multipartCbReplyParams(ctx),
      };

      try {
        await ctx.telegram.sendVideo(chatId, { source: clip.buffer, filename }, extra);
      } catch {
        const { has_spoiler: _s, supports_streaming: _st, duration: _d, ...docExtra } = extra;
        await ctx.telegram.sendDocument(chatId, { source: clip.buffer, filename }, docExtra);
      }
    } catch {
      await ctx.telegram
        .sendMessage(chatId, withSummoner(ctx.from, esc(Cg.RESPONSE.error)), {
          parse_mode: "HTML",
          ...cbReplyParams(ctx),
        })
        .catch(() => {});
    }
  }),
];
