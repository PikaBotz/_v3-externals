// "for:anya.v3:all@>=3.1.0"
/**
 * Shared Adult (18+) NSFW Anime Artwork Engine for AnyaBotV3 External Plugins.
 *
 * Strictly adult-only anime artwork (explicitly excludes underage tags) with
 * automatic multi-provider failover across:
 *   - nekobot.xyz     (https://nekobot.xyz/api/image?type=...)
 *   - nekosapi.com v4 (https://api.nekosapi.com/v4/images/random?rating=explicit|borderline...)
 *   - waifu.im        (https://api.waifu.im/images?IncludedTags=...&IsNsfw=True, optional WAIFU_IM_API_KEY)
 *   - waifu.pics nsfw (https://api.waifu.pics/nsfw/...)
 *
 * Validates binary magic bytes so broken CDN links or HTML challenge pages
 * automatically fail over to the next healthy provider.
 */

const META_TIMEOUT_MS = 9_000;
const IMAGE_TIMEOUT_MS = 14_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB ceiling
const USER_AGENT = "AnyaBotV3-WaifuNSFW/1.0 (+https://github.com/PikaBotz/AnyaBotV3)";
const EXCLUDED_NEKOSAPI_TAGS = "loli,shota,child,underage,cub";

export const WAIFU_NSFW_CATEGORIES = Object.freeze([
  {
    key: "hwaifu",
    cmdName: "hwaifu",
    label: "NSFW Waifu",
    emoji: "🔞",
    aliases: ["nsfwwaifu"],
    desc: "Random 18+ NSFW anime waifu artwork.",
    providers: [
      { id: "waifu.im", tag: "waifu" },
      { id: "nekosapi", tag: "girl", rating: "explicit" },
      { id: "nekobot", tag: "hentai" },
      { id: "waifu.pics", tag: "waifu" },
    ],
  },
  {
    key: "hneko",
    cmdName: "hneko",
    label: "NSFW Neko",
    emoji: "🐱",
    aliases: ["lewdneko", "nsfwneko"],
    desc: "Random 18+ NSFW anime catgirl / neko artwork.",
    providers: [
      { id: "nekobot", tag: "lewdneko" },
      { id: "nekosapi", tag: "catgirl", rating: "explicit" },
      { id: "waifu.pics", tag: "neko" },
    ],
  },
  {
    key: "hkitsune",
    cmdName: "hkitsune",
    label: "NSFW Kitsune",
    emoji: "🦊",
    aliases: [],
    desc: "Random 18+ NSFW anime foxgirl / kitsune artwork.",
    providers: [
      { id: "nekobot", tag: "hkitsune" },
      { id: "nekosapi", tag: "foxgirl", rating: "explicit" },
      { id: "waifu.im", tag: "hentai" },
    ],
  },
  {
    key: "hentai",
    cmdName: "hentai",
    label: "Hentai",
    emoji: "🔥",
    aliases: [],
    desc: "Random 18+ hentai anime artwork.",
    providers: [
      { id: "nekobot", tag: "hentai" },
      { id: "waifu.im", tag: "hentai" },
      { id: "nekosapi", tag: "girl", rating: "explicit" },
      { id: "waifu.pics", tag: "waifu" },
    ],
  },
  {
    key: "ecchi",
    cmdName: "ecchi",
    label: "Ecchi",
    emoji: "💋",
    aliases: ["ero"],
    desc: "Random 18+ suggestive / ecchi anime artwork.",
    providers: [
      { id: "waifu.im", tag: "ecchi" },
      { id: "nekosapi", tag: "girl", rating: "borderline" },
      { id: "nekobot", tag: "hthigh" },
    ],
  },
  {
    key: "milf",
    cmdName: "milf",
    label: "MILF",
    emoji: "🍷",
    aliases: [],
    desc: "Random 18+ mature anime artwork.",
    providers: [
      { id: "waifu.im", tag: "milf" },
      { id: "nekosapi", tag: "mature", rating: "explicit" },
      { id: "nekobot", tag: "hboobs" },
    ],
  },
  {
    key: "paizuri",
    cmdName: "paizuri",
    label: "Paizuri",
    emoji: "💞",
    aliases: [],
    desc: "Random 18+ paizuri anime artwork.",
    providers: [
      { id: "nekobot", tag: "paizuri" },
      { id: "waifu.im", tag: "paizuri" },
      { id: "nekobot", tag: "hboobs" },
    ],
  },
  {
    key: "oral",
    cmdName: "oral",
    label: "Oral",
    emoji: "👅",
    aliases: ["blowjob"],
    desc: "Random 18+ oral anime artwork.",
    providers: [
      { id: "waifu.im", tag: "oral" },
      { id: "nekobot", tag: "blowjob" },
      { id: "waifu.pics", tag: "blowjob" },
    ],
  },
  {
    key: "hboobs",
    cmdName: "hboobs",
    label: "H-Boobs",
    emoji: "🍒",
    aliases: [],
    desc: "Random 18+ anime oppai / hboobs artwork.",
    providers: [
      { id: "nekobot", tag: "hboobs" },
      { id: "waifu.im", tag: "ero" },
      { id: "nekosapi", tag: "breasts", rating: "explicit" },
    ],
  },
  {
    key: "hass",
    cmdName: "hass",
    label: "H-Ass",
    emoji: "🍑",
    aliases: [],
    desc: "Random 18+ anime ass artwork.",
    providers: [
      { id: "nekobot", tag: "hass" },
      { id: "waifu.im", tag: "ass" },
      { id: "nekosapi", tag: "ass", rating: "explicit" },
    ],
  },
]);

const CATEGORY_MAP = new Map();
for (const cat of WAIFU_NSFW_CATEGORIES) {
  CATEGORY_MAP.set(cat.key.toLowerCase(), cat);
  CATEGORY_MAP.set(cat.cmdName.toLowerCase(), cat);
  for (const alias of cat.aliases) {
    CATEGORY_MAP.set(alias.toLowerCase(), cat);
  }
}

export function resolveWaifuNsfwCategory(input) {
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

function detectMediaType(buffer) {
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

async function queryNsfwProvider(provider, { fetchImpl = fetch } = {}) {
  const tag = encodeURIComponent(provider.tag);
  const headers = { Accept: "application/json", "User-Agent": USER_AGENT };

  if (provider.id === "nekobot") {
    const res = await fetchImpl(`https://nekobot.xyz/api/image?type=${tag}`, {
      headers,
      signal: AbortSignal.timeout(META_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data?.success === false || !isSafeHttpUrl(data?.message)) {
      throw new Error("empty or failed response");
    }
    return {
      url: data.message.trim(),
      artist: null,
      sourceUrl: null,
      provider: "nekobot",
    };
  }

  if (provider.id === "waifu.im") {
    const apiKey = String(process.env.WAIFU_IM_API_KEY || "").trim();
    const waifuHeaders = apiKey ? { ...headers, "X-Api-Key": apiKey } : headers;
    const endpoints = [
      `https://api.waifu.im/images?IncludedTags=${tag}&IsNsfw=True`,
      `https://api.waifu.im/search?included_tags=${tag}&is_nsfw=true`,
    ];

    let lastErr = "no response";
    for (const url of endpoints) {
      try {
        const res = await fetchImpl(url, {
          headers: waifuHeaders,
          signal: AbortSignal.timeout(META_TIMEOUT_MS),
        });
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const data = await res.json();
        const item =
          (Array.isArray(data?.images) ? data.images[0] : null) ||
          (Array.isArray(data?.items) ? data.items[0] : null);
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
          provider: "waifu.im",
        };
      } catch (err) {
        lastErr = err?.message || String(err);
      }
    }
    throw new Error(lastErr);
  }

  if (provider.id === "nekosapi") {
    const rating = encodeURIComponent(provider.rating || "explicit");
    const res = await fetchImpl(
      `https://api.nekosapi.com/v4/images/random?rating=${rating}&limit=1&tags=${tag}&without_tags=${encodeURIComponent(EXCLUDED_NEKOSAPI_TAGS)}`,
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

  if (provider.id === "waifu.pics") {
    const res = await fetchImpl(`https://api.waifu.pics/nsfw/${tag}`, {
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

export async function downloadWaifuNsfwMedia(url, { fetchImpl = fetch, allowGif = true } = {}) {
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

  const detected = detectMediaType(buffer);
  if (!detected) {
    throw new Error("Response is not a valid image binary");
  }
  if (detected.isGif && !allowGif) {
    throw new Error("GIF skipped for static image target");
  }

  return { buffer, mime: detected.mime, ext: detected.ext, isGif: detected.isGif };
}

function orderProviders(providers, { shufflePrimary = true } = {}) {
  if (!shufflePrimary || providers.length <= 1) return [...providers];
  const primary = providers.filter((p) => p.id !== "waifu.pics");
  const fallback = providers.filter((p) => p.id === "waifu.pics");
  for (let i = primary.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [primary[i], primary[j]] = [primary[j], primary[i]];
  }
  return [...primary, ...fallback];
}

/**
 * Fetches AND downloads a verified 18+ NSFW anime artwork buffer for the requested
 * category, automatically failing over across providers until a valid image succeeds.
 */
export async function fetchWaifuNsfwImage(
  categoryOrKey,
  { fetchImpl = fetch, shufflePrimary = true, allowGif = true } = {},
) {
  const category =
    typeof categoryOrKey === "string"
      ? resolveWaifuNsfwCategory(categoryOrKey)
      : categoryOrKey;

  if (!category || !Array.isArray(category.providers)) {
    throw new Error(`Unknown Waifu NSFW category '${categoryOrKey}'.`);
  }

  const chain = orderProviders(category.providers, { shufflePrimary });
  const errors = [];

  for (const prov of chain) {
    try {
      const meta = await queryNsfwProvider(prov, { fetchImpl });
      const media = await downloadWaifuNsfwMedia(meta.url, { fetchImpl, allowGif });
      return {
        category,
        ...meta,
        ...media,
      };
    } catch (err) {
      errors.push(`${prov.id}: ${err?.message || err}`);
    }
  }

  throw new Error(`All NSFW anime image providers failed (${errors.join(" | ")})`);
}
