// "for:anya.v3:tg@>=3.1.0"
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import Cg from "../../../config.js";
import { ROOT } from "#core/paths.js";
import { cmd } from "#core/plugins.js";
import {
  esc,
  quote,
  summonedBy,
  withSummoner,
  cbReplyParams,
} from "#tg/utils.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/downloader/tik-porn.core.js",
      path: "plugins/shared/downloader/tik-porn.core.js",
      force: true,
    },
  ],
};

const TIKPORN_BASE_URL = "https://tik.porn";
const TIKPORN_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let cachedCoreMod = { mtimeMs: -1, mod: null };

async function loadTikPornCore() {
  const corePath = path.join(ROOT, "plugins", "shared", "downloader", "tik-porn.core.js");
  const mtimeMs = fs.statSync(corePath).mtimeMs;
  if (!cachedCoreMod.mod || cachedCoreMod.mtimeMs !== mtimeMs) {
    cachedCoreMod = {
      mtimeMs,
      mod: await import(`${pathToFileURL(corePath).href}?t=${Math.trunc(mtimeMs)}`),
    };
  }
  return cachedCoreMod.mod;
}

function buildTikPornReferer({ query, tag, action } = {}) {
  if (query) return `${TIKPORN_BASE_URL}/?s=${encodeURIComponent(String(query).trim())}`;
  if (tag) return `${TIKPORN_BASE_URL}/tag/${encodeURIComponent(String(tag).trim().replace(/^#/, ""))}`;
  if (action) return `${TIKPORN_BASE_URL}/action/${encodeURIComponent(String(action).trim())}`;
  return `${TIKPORN_BASE_URL}/`;
}

function parseTikPornArgs(args = []) {
  const tokens = Array.isArray(args) ? args.map((a) => String(a || "").trim()).filter(Boolean) : [];
  let quality = "sd";
  let tag = null;
  let action = null;
  const queryParts = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const lower = tok.toLowerCase();
    if (lower === "--hd" || lower === "-hd") { quality = "hd"; continue; }
    if (lower === "--sd" || lower === "-sd") { quality = "sd"; continue; }
    if ((lower === "--tag" || lower === "-t") && tokens[i + 1]) {
      tag = tokens[++i].replace(/^#/, "");
      continue;
    }
    if ((lower === "--action" || lower === "-a") && tokens[i + 1]) {
      action = tokens[++i];
      continue;
    }
    if (tok.startsWith("#") && tok.length > 1 && !tag) {
      tag = tok.slice(1);
      continue;
    }
    queryParts.push(tok);
  }

  const query = !tag && !action && queryParts.length > 0 ? queryParts.join(" ") : null;
  return { quality, query, tag, action };
}

function encodeTikPornSpec({ quality = "sd", query = null, tag = null, action = null } = {}) {
  const qFlag = quality === "hd" ? "hd" : "sd";
  if (tag) return `${qFlag}|t|${tag}`;
  if (action) return `${qFlag}|a|${action}`;
  if (query) return `${qFlag}|q|${query}`;
  return `${qFlag}|h|`;
}

function decodeTikPornSpec(spec = "") {
  const parts = String(spec || "").split("|");
  const quality = parts[0] === "hd" ? "hd" : "sd";
  const mode = parts[1] || "h";
  const value = parts.slice(2).join("|").trim() || null;
  return {
    quality,
    tag: mode === "t" ? value : null,
    action: mode === "a" ? value : null,
    query: mode === "q" ? value : null,
  };
}

async function downloadTikPornBuffer(url, referer = `${TIKPORN_BASE_URL}/`) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": TIKPORN_UA,
      Referer: referer,
      Origin: TIKPORN_BASE_URL,
      Accept: "video/mp4,video/*;q=0.9,*/*;q=0.8",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(35_000),
  });
  if (!res.ok) throw new Error(`TikPorn CDN HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) throw new Error("TikPorn CDN returned an empty video");
  const ftyp = buffer.subarray(4, 8).toString("ascii");
  if (ftyp !== "ftyp" && !/video\//i.test(String(res.headers.get("content-type") || ""))) {
    throw new Error("TikPorn CDN response is not a valid MP4 video");
  }
  return buffer;
}

async function fetchTikPornClip(opts = {}) {
  const { getTikPornVideos } = await loadTikPornCore();
  if (typeof getTikPornVideos !== "function") {
    throw new Error("tik-porn.core.js does not export getTikPornVideos");
  }
  const referer = buildTikPornReferer(opts);
  let lastErr = null;

  for (const useCache of [true, false]) {
    const list = await getTikPornVideos({ ...opts, limit: 1, useCache });
    const item = Array.isArray(list) ? list[0] : null;
    if (!item?.url) {
      lastErr = new Error("No TikPorn videos found");
      if (!useCache) break;
      continue;
    }
    try {
      const buffer = await downloadTikPornBuffer(item.url, referer);
      return { ...item, buffer };
    } catch (err) {
      lastErr = err;
      const altUrl = opts.quality === "hd" ? item.url : item.hdUrl;
      if (altUrl && altUrl !== item.url) {
        try {
          const buffer = await downloadTikPornBuffer(altUrl, referer);
          return { ...item, url: altUrl, buffer };
        } catch {}
      }
    }
  }

  throw lastErr || new Error("Failed to fetch TikPorn video");
}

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
