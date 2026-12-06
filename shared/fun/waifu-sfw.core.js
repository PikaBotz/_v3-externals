// "for:anya.v3:all@>=3.1.0"
/**
 * Shared SFW Anime / Waifu Artwork Engine for AnyaBotV3 External Plugins.
 *
 * Strictly SFW, zero-API-key, multi-provider automatic failover across:
 *   - nekos.best v2   (https://nekos.best/api/v2/...)
 *   - waifu.im        (https://api.waifu.im/search?...&is_nsfw=false)
 *   - nekosia.cat v1  (https://api.nekosia.cat/api/v1/images/...)
 *   - nekosapi.com v4 (https://api.nekosapi.com/v4/images/random?rating=safe...)
 *   - waifu.pics sfw  (https://api.waifu.pics/sfw/...)
 *
 * Downloads and validates image magic bytes so broken CDN links or Cloudflare
 * HTML error pages automatically trigger the next healthy provider.
 */

const META_TIMEOUT_MS = 9_000;
const IMAGE_TIMEOUT_MS = 14_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB ceiling (safe for WA & TG)
const USER_AGENT = "AnyaBotV3-WaifuSFW/1.0 (+https://github.com/PikaBotz/AnyaBotV3)";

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
      { id: "waifu.im", tag: "waifu" },
      { id: "nekosia.cat", tag: "cute" },
      { id: "nekosapi", tag: "girl" },
      { id: "waifu.pics", tag: "waifu" },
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
      { id: "waifu.pics", tag: "neko" },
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
      { id: "waifu.im", tag: "maid" },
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
      { id: "waifu.im", tag: "uniform" },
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
      { id: "waifu.pics", tag: "shinobu" },
      { id: "waifu.im", tag: "waifu" },
      { id: "nekos.best", tag: "waifu" },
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
      { id: "waifu.pics", tag: "megumin" },
      { id: "waifu.im", tag: "waifu" },
      { id: "nekos.best", tag: "waifu" },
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
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { mime: "image/png", ext: "png" };
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  // GIF: GIF87a / GIF89a
  const head = buffer.subarray(0, 4).toString("ascii");
  if (head === "GIF8") {
    return { mime: "image/gif", ext: "gif" };
  }
  return null;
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
      sourceUrl: isSafeHttpUrl(item.source_url) ? item.source_url.trim() : (isSafeHttpUrl(item.artist_href) ? item.artist_href.trim() : null),
      provider: "nekos.best",
    };
  }

  if (provider.id === "waifu.im") {
    const res = await fetchImpl(
      `https://api.waifu.im/search?included_tags=${tag}&is_nsfw=false`,
      { headers, signal: AbortSignal.timeout(META_TIMEOUT_MS) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const item =
      (Array.isArray(data?.images) ? data.images[0] : null) ||
      (Array.isArray(data?.items) ? data.items[0] : null);
    if (!isSafeHttpUrl(item?.url) || item?.is_nsfw === true) throw new Error("empty or nsfw item");
    const artistName =
      item?.artist?.name ||
      (Array.isArray(item?.artists) ? item.artists[0]?.name : null) ||
      null;
    return {
      url: item.url.trim(),
      artist: artistName,
      sourceUrl: isSafeHttpUrl(item?.source) ? item.source.trim() : null,
      provider: "waifu.im",
    };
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
      `https://api.nekosapi.com/v4/images/random?rating=safe&limit=1&tags=${tag}`,
      { headers, signal: AbortSignal.timeout(META_TIMEOUT_MS) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
    const item = list[0];
    if (!isSafeHttpUrl(item?.url)) throw new Error("empty url");
    if (item?.rating && String(item.rating).toLowerCase() !== "safe") {
      throw new Error("non-safe rating rejected");
    }
    return {
      url: item.url.trim(),
      artist: item.artist_name || null,
      sourceUrl: isSafeHttpUrl(item.source_url) ? item.source_url.trim() : null,
      provider: "nekosapi",
    };
  }

  if (provider.id === "waifu.pics") {
    const res = await fetchImpl(`https://api.waifu.pics/sfw/${tag}`, {
      headers,
      signal: AbortSignal.timeout(META_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!isSafeHttpUrl(data?.url)) throw new Error("empty url");
    return {
      url: data.url.trim(),
      artist: null,
      sourceUrl: null,
      provider: "waifu.pics",
    };
  }

  throw new Error(`Unsupported provider: ${provider.id}`);
}

export async function downloadWaifuImage(url, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Image HTTP ${res.status}`);

  const cl = Number(res.headers?.get?.("content-length") || 0);
  if (cl > MAX_IMAGE_BYTES) {
    throw new Error(`Image too large (${Math.round(cl / 1024 / 1024)} MB)`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error("Invalid image size");
  }

  const detected = detectImageType(buffer);
  if (!detected) {
    throw new Error("Response is not a valid image binary");
  }

  return { buffer, mime: detected.mime, ext: detected.ext };
}

function orderProviders(providers, { shufflePrimary = true } = {}) {
  if (!shufflePrimary || providers.length <= 1) return [...providers];
  // Keep waifu.pics at the back as a last-resort fallback except when it is explicitly primary (e.g. shinobu/megumin)
  const firstIsWaifuPics = providers[0]?.id === "waifu.pics";
  if (firstIsWaifuPics) return [...providers];

  const primary = providers.filter((p) => p.id !== "waifu.pics");
  const fallback = providers.filter((p) => p.id === "waifu.pics");
  for (let i = primary.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [primary[i], primary[j]] = [primary[j], primary[i]];
  }
  return [...primary, ...fallback];
}

/**
 * Fetches AND downloads a verified SFW anime image buffer for the requested category,
 * failing over cleanly across all configured providers until a valid image is retrieved.
 *
 * @param {string|Object} categoryOrKey
 * @param {{ fetchImpl?: typeof fetch, shufflePrimary?: boolean }} [opts]
 * @returns {Promise<{ category: Object, buffer: Buffer, mime: string, ext: string, url: string, artist: string|null, sourceUrl: string|null, provider: string }>}
 */
export async function fetchWaifuSfwImage(categoryOrKey, { fetchImpl = fetch, shufflePrimary = true } = {}) {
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
      const media = await downloadWaifuImage(meta.url, { fetchImpl });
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
