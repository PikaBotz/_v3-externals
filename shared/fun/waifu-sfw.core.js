// "for:anya.v3:all@>=3.1.0"
/**
 * Shared SFW Anime / Waifu Artwork Engine for AnyaBotV3 External Plugins.
 *
 * Zero-API-key, multi-provider automatic failover across active APIs:
 *   - nekos.best v2   (https://nekos.best/api/v2/...)
 *   - waifu.best      (https://api.waifu.best/images?IncludedTags=...&IsNsfw=False&OrderBy=Random&PageSize=1)
 *   - nekosia.cat v1  (https://api.nekosia.cat/api/v1/images/...)
 *   - nekosapi.com v4 (https://api.nekosapi.com/v4/images/random?...)
 *
 * Validates binary magic bytes and normalizes WebP -> JPEG via `sharp` for WhatsApp.
 */

import sharp from "sharp";

const META_TIMEOUT_MS = 8_000;
const IMAGE_TIMEOUT_MS = 14_000;
const USER_AGENT = "AnyaBotV3-WaifuSFW/1.2 (+https://github.com/PikaBotz/AnyaBotV3)";

const WAIFU_BEST_BASES = [
  "https://api.waifu.best",
  "https://waifu-api-eosin.vercel.app",
];

export const WAIFU_SFW_CATEGORIES = Object.freeze([
  {
    key: "waifu",
    cmdName: "waifu",
    label: "Waifu",
    emoji: "💖",
    aliases: [],
    desc: "Random high-res SFW anime waifu artwork.",
    providers: [
      { id: "nekos.best", tag: "waifu" },
      { id: "waifu.best", tag: "waifu" },
      { id: "nekosia.cat", tag: "cute" },
      { id: "nekosapi", tag: "girl" },
    ],
  },
  {
    key: "neko",
    cmdName: "neko",
    label: "Neko",
    emoji: "🐱",
    aliases: ["catgirl"],
    desc: "Random high-res SFW anime catgirl / neko artwork.",
    providers: [
      { id: "nekos.best", tag: "neko" },
      { id: "nekosia.cat", tag: "catgirl" },
      { id: "nekosapi", tag: "catgirl" },
    ],
  },
  {
    key: "kitsune",
    cmdName: "kitsune",
    label: "Kitsune",
    emoji: "🦊",
    aliases: ["foxgirl"],
    desc: "Random high-res SFW anime foxgirl / kitsune artwork.",
    providers: [
      { id: "nekos.best", tag: "kitsune" },
      { id: "nekosia.cat", tag: "foxgirl" },
      { id: "nekosapi", tag: "foxgirl" },
    ],
  },
  {
    key: "husbando",
    cmdName: "husbando",
    label: "Husbando",
    emoji: "💙",
    aliases: [],
    desc: "Random high-res SFW anime husbando artwork.",
    providers: [
      { id: "nekos.best", tag: "husbando" },
      { id: "nekosapi", tag: "boy" },
    ],
  },
  {
    key: "maid",
    cmdName: "maid",
    label: "Maid",
    emoji: "🎀",
    aliases: [],
    desc: "Random high-res SFW anime maid artwork.",
    providers: [
      { id: "waifu.best", tag: "maid" },
      { id: "nekosia.cat", tag: "maid" },
      { id: "nekosapi", tag: "maid" },
    ],
  },
  {
    key: "uniwaifu",
    cmdName: "uniwaifu",
    label: "Uniform Waifu",
    emoji: "🎒",
    aliases: [],
    desc: "Random high-res SFW anime school-uniform waifu artwork.",
    providers: [
      { id: "waifu.best", tag: "uniform" },
      { id: "nekosia.cat", tag: "uniform" },
      { id: "nekosapi", tag: "school_uniform" },
    ],
  },
  {
    key: "shinobu",
    cmdName: "shinobu",
    label: "Shinobu",
    emoji: "🦋",
    aliases: [],
    desc: "Random SFW Shinobu anime artwork.",
    providers: [
      { id: "waifu.best", tag: "waifu" },
      { id: "nekos.best", tag: "waifu" },
      { id: "nekosia.cat", tag: "cute" },
    ],
  },
  {
    key: "megumin",
    cmdName: "megumin",
    label: "Megumin",
    emoji: "💥",
    aliases: [],
    desc: "Random SFW Megumin anime artwork.",
    providers: [
      { id: "waifu.best", tag: "waifu" },
      { id: "nekos.best", tag: "waifu" },
      { id: "nekosia.cat", tag: "cute" },
    ],
  },
]);

const CATEGORY_MAP = new Map();
for (const cat of WAIFU_SFW_CATEGORIES) {
  CATEGORY_MAP.set(cat.key.toLowerCase(), cat);
  CATEGORY_MAP.set(cat.cmdName.toLowerCase(), cat);
  for (const alias of cat.aliases) {
    CATEGORY_MAP.set(alias.toLowerCase(), cat);
  }
}

export function resolveWaifuCategory(input) {
  const key = String(input || "").trim().toLowerCase();
  if (!key) return null;
  return CATEGORY_MAP.get(key) || null;
}

function isSafeHttpUrl(url) {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg", isGif: false };
  }
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { mime: "image/png", ext: "png", isGif: false };
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp", isGif: false };
  }
  if (buffer.subarray(0, 4).toString("ascii") === "GIF8") {
    return { mime: "image/gif", ext: "gif", isGif: true };
  }
  return null;
}

export async function gifFirstFrameToJpeg(buffer) {
  return sharp(buffer, { animated: false }).jpeg({ quality: 90 }).toBuffer();
}

async function queryProvider(provider, { fetchImpl = fetch } = {}) {
  const tag = encodeURIComponent(provider.tag);
  const headers = { Accept: "application/json", "User-Agent": USER_AGENT };

  if (provider.id === "nekos.best") {
    const res = await fetchImpl(`https://nekos.best/api/v2/${tag}`, {
      headers,
      signal: AbortSignal.timeout(META_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const item = Array.isArray(data?.results) ? data.results[0] : null;
    if (!isSafeHttpUrl(item?.url)) throw new Error("empty url");
    return {
      url: item.url.trim(),
      artist: item.artist_name || null,
      sourceUrl: isSafeHttpUrl(item.source_url)
        ? item.source_url.trim()
        : (isSafeHttpUrl(item.artist_href) ? item.artist_href.trim() : null),
      provider: "nekos.best",
    };
  }

  if (provider.id === "waifu.best") {
    let lastErr = "no response";
    for (const base of WAIFU_BEST_BASES) {
      try {
        const res = await fetchImpl(
          `${base}/images?IncludedTags=${tag}&IsNsfw=False&OrderBy=Random&PageSize=1`,
          { headers, signal: AbortSignal.timeout(META_TIMEOUT_MS) },
        );
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const data = await res.json();
        const item =
          (Array.isArray(data?.items) ? data.items[0] : null) ||
          (Array.isArray(data?.images) ? data.images[0] : null);
        if (!isSafeHttpUrl(item?.url)) {
          lastErr = "empty item";
          continue;
        }
        const artistName =
          item?.artist?.name ||
          (Array.isArray(item?.artists) ? item.artists[0]?.name : null) ||
          null;
        return {
          url: item.url.trim(),
          artist: artistName,
          sourceUrl: isSafeHttpUrl(item?.source) ? item.source.trim() : null,
          provider: "waifu.best",
        };
      } catch (err) {
        lastErr = err?.message || String(err);
      }
    }
    throw new Error(lastErr);
  }

  if (provider.id === "nekosia.cat") {
    const res = await fetchImpl(
      `https://api.nekosia.cat/api/v1/images/${tag}?count=1`,
      { headers, signal: AbortSignal.timeout(META_TIMEOUT_MS) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const url = data?.image?.compressed?.url || data?.image?.original?.url;
    if (!isSafeHttpUrl(url)) throw new Error("empty url");
    const artist = data?.attribution?.artist?.username || null;
    const sourceUrl = data?.attribution?.source?.url || null;
    return {
      url: url.trim(),
      artist,
      sourceUrl: isSafeHttpUrl(sourceUrl) ? sourceUrl.trim() : null,
      provider: "nekosia.cat",
    };
  }

  if (provider.id === "nekosapi") {
    const res = await fetchImpl(
      `https://api.nekosapi.com/v4/images/random?limit=1&tags=${tag}`,
      { headers, signal: AbortSignal.timeout(META_TIMEOUT_MS) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
    const item = list[0];
    if (!isSafeHttpUrl(item?.url)) throw new Error("empty url");
    return {
      url: item.url.trim(),
      artist: item.artist_name || null,
      sourceUrl: isSafeHttpUrl(item.source_url) ? item.source_url.trim() : null,
      provider: "nekosapi",
    };
  }

  throw new Error(`Unsupported provider: ${provider.id}`);
}

export async function downloadWaifuImage(url, { fetchImpl = fetch, convertWebpToJpeg = false } = {}) {
  const res = await fetchImpl(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Image HTTP ${res.status}`);

  let buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0) {
    throw new Error("Empty image response");
  }

  const detected = detectImageType(buffer);
  if (!detected) {
    throw new Error("Response is not a valid image binary");
  }

  let { mime, ext, isGif } = detected;

  // WhatsApp `imageMessage` drops or fails to display `image/webp`; normalize to JPEG
  if (convertWebpToJpeg && mime === "image/webp") {
    buffer = await sharp(buffer).jpeg({ quality: 92 }).toBuffer();
    mime = "image/jpeg";
    ext = "jpg";
  }

  return { buffer, mime, ext, isGif };
}

function orderProviders(providers, { shufflePrimary = true } = {}) {
  if (!shufflePrimary || providers.length <= 1) return [...providers];
  const copy = [...providers];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function fetchWaifuSfwImage(
  categoryOrKey,
  { fetchImpl = fetch, shufflePrimary = true, convertWebpToJpeg = false } = {},
) {
  const category =
    typeof categoryOrKey === "string"
      ? resolveWaifuCategory(categoryOrKey)
      : categoryOrKey;

  if (!category || !Array.isArray(category.providers)) {
    throw new Error(`Unknown Waifu SFW category '${categoryOrKey}'.`);
  }

  const chain = orderProviders(category.providers, { shufflePrimary });
  const errors = [];

  for (const prov of chain) {
    try {
      const meta = await queryProvider(prov, { fetchImpl });
      const media = await downloadWaifuImage(meta.url, { fetchImpl, convertWebpToJpeg });
      return {
        category,
        ...meta,
        ...media,
      };
    } catch (err) {
      errors.push(`${prov.id}: ${err?.message || err}`);
    }
  }

  throw new Error(`All SFW anime image providers failed (${errors.join(" | ")})`);
}
