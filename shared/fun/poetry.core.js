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
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const FALLBACK_POEMS = [
  {
    title: "Fire and Ice",
    author: "Robert Frost",
    lines: [
      "Some say the world will end in fire,",
      "Some say in ice.",
      "From what I've tasted of desire",
      "I hold with those who favor fire.",
      "But if it had to perish twice,",
      "I think I know enough of hate",
      "To say that for destruction ice",
      "Is also great",
      "And would suffice.",
    ],
    url: "https://poets.org/poem/fire-and-ice",
  },
  {
    title: "Hope is the thing with feathers",
    author: "Emily Dickinson",
    lines: [
      "Hope is the thing with feathers",
      "That perches in the soul,",
      "And sings the tune without the words,",
      "And never stops at all,",
      "",
      "And sweetest in the gale is heard;",
      "And sore must be the storm",
      "That could abash the little bird",
      "That kept so many warm.",
    ],
    url: "https://poets.org/poem/hope-thing-feathers-254",
  },
];

function formatPoemEntry(raw, source = "poetrydb") {
  const linesArr = Array.isArray(raw?.lines)
    ? raw.lines
    : String(raw?.poem || raw?.lines || "").split("\n");
  const cleanLines = linesArr.map((l) => String(l ?? "").trimEnd());
  const fullBody = cleanLines.join("\n").trim();
  if (!fullBody) return null;

  const trimmed = fullBody.length > 2600 ? `${fullBody.slice(0, 2600).trimEnd()}\n…` : fullBody;
  return {
    ok: true,
    source,
    title: String(raw.title || "Untitled Poem").trim(),
    author: String(raw.author || "Unknown Poet").trim(),
    lineCount: Number(raw.linecount || cleanLines.filter(Boolean).length),
    poem: trimmed,
    url: raw.url || "",
  };
}

async function fetchFromPoetryDb(query, { fetchImpl = fetch } = {}) {
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };

  if (!query) {
    // Random poem (keep under 40 lines for readable chat cards)
    const res = await fetchImpl("https://poetrydb.org/random,linecount/5;16", {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => null);
    let data = res?.ok ? await res.json().catch(() => null) : null;
    if (!Array.isArray(data) || data.length === 0) {
      const r2 = await fetchImpl("https://poetrydb.org/random", {
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (r2.ok) data = await r2.json();
    }
    if (Array.isArray(data) && data.length > 0) {
      const reasonable = data.filter((p) => Number(p.linecount || 0) <= 60);
      const pick = (reasonable.length ? reasonable : data)[Math.floor(Math.random() * (reasonable.length || data.length))];
      return formatPoemEntry(pick, "poetrydb");
    }
    return null;
  }

  // Search by title first, then by author
  for (const field of ["title", "author"]) {
    const res = await fetchImpl(`https://poetrydb.org/${field}/${encodeURIComponent(query)}`, {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) continue;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      const shortOnes = data.filter((p) => Number(p.linecount || 0) <= 70);
      const pool = shortOnes.length ? shortOnes : data;
      const pick = pool[Math.floor(Math.random() * Math.min(pool.length, 6))];
      return formatPoemEntry(pick, "poetrydb");
    }
  }
  return null;
}

async function fetchFromPoetsOrg(query, { fetchImpl = fetch } = {}) {
  if (!query) return null;
  const searchRes = await fetchImpl(`https://poets.org/search?combine=${encodeURIComponent(query)}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!searchRes.ok) return null;
  const html = await searchRes.text();
  const hrefMatch = html.match(/href=["'](\/poem\/[a-zA-Z0-9-]+)["']/i);
  if (!hrefMatch?.[1]) return null;

  const poemUrl = `https://poets.org${hrefMatch[1]}`;
  const pageRes = await fetchImpl(poemUrl, {
    headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!pageRes.ok) return null;
  const pageHtml = await pageRes.text();
  const ldMatch = pageHtml.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!ldMatch) return null;

  const json = JSON.parse(ldMatch[1]);
  const graph = Array.isArray(json?.["@graph"]) ? json["@graph"] : [json];
  const details = graph.find((it) => it?.["@type"] === "Article" || it?.headline);
  if (!details?.description) return null;

  return formatPoemEntry(
    {
      title: decodeHtml(details.headline || query),
      author: decodeHtml(details.author?.name || "Unknown Poet"),
      poem: decodeHtml(details.description),
      url: details.mainEntityOfPage || poemUrl,
    },
    "poets.org",
  );
}

/**
 * Fetches a poem by title/author query or picks a random classic poem.
 */
export async function searchPoetry(rawQuery = "", { fetchImpl = fetch } = {}) {
  const query = String(rawQuery || "").replace(/\s+/g, " ").trim();

  for (const runner of [
    () => fetchFromPoetryDb(query, { fetchImpl }),
    () => fetchFromPoetsOrg(query, { fetchImpl }),
  ]) {
    try {
      const hit = await runner();
      if (hit?.ok) return hit;
    } catch {}
  }

  if (!query) {
    const fb = FALLBACK_POEMS[Math.floor(Math.random() * FALLBACK_POEMS.length)];
    return formatPoemEntry(fb, "builtin");
  }

  return { ok: false, notFound: true, query, error: `No poem found for "${query}". Try a different title or poet name!` };
}
