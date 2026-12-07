// "for:anya.v3:wa@>=3.1.0"
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import Cg from "../../../config.js";
import { ROOT } from "#core/paths.js";
import { cmd } from "#core/plugins.js";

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
