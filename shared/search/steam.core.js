// "for:anya.v3:all@>=3.1.0"

const REQUEST_TIMEOUT_MS = 10_000;
const USER_AGENT = "AnyaBotV3/3.1.0 (https://github.com/PikaBotz/AnyaBotV3)";

function decodeHtml(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatUsdCents(cents) {
  const num = Number(cents);
  if (!Number.isFinite(num) || num <= 0) return "Free";
  return `$${(num / 100).toFixed(2)} USD`;
}

export function formatPlatforms(platforms = {}) {
  const list = [];
  if (platforms.windows) list.push("Windows");
  if (platforms.mac) list.push("macOS");
  if (platforms.linux) list.push("Linux");
  return list.length ? list.join(" • ") : "PC";
}

/**
 * Searches Steam Store (USD / cc=US) for matching games/apps.
 * Official zero-key Steam Store Search API.
 */
export async function searchSteamStore(rawQuery, { limit = 5, fetchImpl = fetch } = {}) {
  const query = String(rawQuery || "").replace(/\s+/g, " ").trim();
  if (!query) return { ok: false, query: "", results: [], error: "Please provide a game title to search on Steam." };

  const safeLimit = Math.max(1, Math.min(8, Math.floor(Number(limit) || 5)));

  // Direct AppID lookup support (e.g. `/steam 730` or Steam URL)
  const idMatch = query.match(/store\.steampowered\.com\/app\/(\d+)/i) || (/^\d{2,9}$/.test(query) ? [null, query] : null);
  if (idMatch?.[1]) {
    const detail = await fetchSteamAppDetails(idMatch[1], { fetchImpl });
    if (detail.ok) {
      return {
        ok: true,
        query,
        results: [
          {
            appId: detail.appId,
            name: detail.name,
            priceText: detail.priceText,
            discountPct: detail.discountPct,
            url: detail.url,
            image: detail.headerImage,
            platforms: detail.platforms,
          },
        ],
        topDetail: detail,
      };
    }
  }

  try {
    const url =
      "https://store.steampowered.com/api/storesearch/?" +
      new URLSearchParams({ term: query, l: "english", cc: "US" }).toString();
    const res = await fetchImpl(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Steam Store HTTP ${res.status}`);
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];

    const results = items.slice(0, safeLimit).map((item) => {
      const p = item.price || null;
      let priceText = "Free / TBA";
      let discountPct = 0;
      if (p) {
        discountPct = Number(p.discount_percent || 0);
        const finalStr = formatUsdCents(p.final);
        if (discountPct > 0 && p.initial) {
          priceText = `${finalStr} (-${discountPct}% off ${formatUsdCents(p.initial)})`;
        } else {
          priceText = finalStr;
        }
      }
      return {
        appId: String(item.id),
        name: decodeHtml(item.name || "Unknown Game"),
        priceText,
        discountPct,
        metascore: item.metascore ? String(item.metascore) : "",
        url: `https://store.steampowered.com/app/${item.id}/`,
        image: item.tiny_image || null,
        platforms: formatPlatforms(item.platforms),
      };
    });

    if (results.length === 0) {
      return { ok: false, notFound: true, query, results: [], error: `No Steam games found for "${query}".` };
    }

    const topDetail = await fetchSteamAppDetails(results[0].appId, { fetchImpl }).catch(() => null);
    return { ok: true, query, results, topDetail: topDetail?.ok ? topDetail : null };
  } catch (err) {
    return { ok: false, query, results: [], error: `Steam search failed: ${err?.message || err}` };
  }
}

/**
 * Fetches rich USD details for a specific Steam AppID (`cc=US`).
 */
export async function fetchSteamAppDetails(appId, { fetchImpl = fetch } = {}) {
  const id = String(appId || "").replace(/\D/g, "");
  if (!id) return { ok: false, error: "Invalid Steam AppID." };

  try {
    const url =
      "https://store.steampowered.com/api/appdetails?" +
      new URLSearchParams({ appids: id, cc: "US", l: "english" }).toString();
    const res = await fetchImpl(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Steam AppDetails HTTP ${res.status}`);
    const json = await res.json();
    const entry = json?.[id];
    if (!entry?.success || !entry?.data) {
      return { ok: false, error: `Steam app #${id} not found.` };
    }
    const d = entry.data;

    let priceText = "Free to Play";
    let discountPct = 0;
    if (d.is_free) {
      priceText = "Free to Play";
    } else if (d.price_overview) {
      const po = d.price_overview;
      discountPct = Number(po.discount_percent || 0);
      const finalFmt = po.final_formatted || formatUsdCents(po.final);
      const initFmt = po.initial_formatted || formatUsdCents(po.initial);
      priceText = discountPct > 0 ? `${finalFmt} USD (-${discountPct}% off ${initFmt})` : `${finalFmt} USD`;
    } else if (d.release_date?.coming_soon) {
      priceText = "Coming Soon";
    } else {
      priceText = "N/A";
    }

    const genres = Array.isArray(d.genres) ? d.genres.map((g) => g.description).filter(Boolean).slice(0, 5).join(", ") : "N/A";
    const developers = Array.isArray(d.developers) && d.developers.length ? d.developers.slice(0, 3).join(", ") : "N/A";
    const publishers = Array.isArray(d.publishers) && d.publishers.length ? d.publishers.slice(0, 3).join(", ") : "N/A";
    const releaseDate = d.release_date?.coming_soon
      ? `Coming Soon (${d.release_date?.date || "TBA"})`
      : d.release_date?.date || "N/A";

    return {
      ok: true,
      appId: id,
      name: decodeHtml(d.name || `App ${id}`),
      type: d.type || "game",
      priceText,
      discountPct,
      isFree: Boolean(d.is_free),
      genres,
      developers,
      publishers,
      releaseDate,
      platforms: formatPlatforms(d.platforms),
      metacritic: d.metacritic?.score ? `${d.metacritic.score}/100` : "N/A",
      recommendations: d.recommendations?.total ? Number(d.recommendations.total).toLocaleString("en-US") : "N/A",
      description: decodeHtml(d.short_description || "No description available.").slice(0, 420),
      headerImage: d.header_image && /^https?:\/\//i.test(d.header_image) ? d.header_image : null,
      url: `https://store.steampowered.com/app/${id}/`,
    };
  } catch (err) {
    return { ok: false, error: `Steam details lookup failed: ${err?.message || err}` };
  }
}
