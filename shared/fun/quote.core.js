// "for:anya.v3:all@>=3.1.0"

const REQUEST_TIMEOUT_MS = 8_000;
const USER_AGENT = "AnyaBotV3/3.1.0 (https://github.com/PikaBotz/AnyaBotV3)";

const FALLBACK_QUOTES = [
  { author: "Albert Einstein", body: "Imagination is more important than knowledge." },
  { author: "Seneca", body: "Luck is what happens when preparation meets opportunity." },
  { author: "Marcus Aurelius", body: "You have power over your mind — not outside events. Realize this, and you will find strength." },
  { author: "Bruce Lee", body: "Be water, my friend." },
  { author: "Maya Angelou", body: "Do the best you can until you know better. Then when you know better, do better." },
];

/**
 * Fetches an inspiring quote from FavQs QOTD (`favqs.com/api/qotd`)
 * with ZenQuotes (`zenquotes.io/api/random`) and built-in fallback.
 */
export async function fetchRandomQuote({ fetchImpl = fetch } = {}) {
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };

  // 1) FavQs Quote of the Day
  try {
    const res = await fetchImpl("https://favqs.com/api/qotd", {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.quote?.body) {
        return {
          ok: true,
          author: String(data.quote.author || "Unknown").trim(),
          body: String(data.quote.body).trim(),
          tags: Array.isArray(data.quote.tags) ? data.quote.tags.slice(0, 3) : [],
          source: "favqs",
        };
      }
    }
  } catch {}

  // 2) ZenQuotes random quote fallback
  try {
    const res = await fetchImpl("https://zenquotes.io/api/random", {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) {
      const arr = await res.json();
      const first = Array.isArray(arr) ? arr[0] : null;
      if (first?.q && !/too many requests/i.test(first.q)) {
        return {
          ok: true,
          author: String(first.a || "Unknown").trim(),
          body: String(first.q).trim(),
          tags: [],
          source: "zenquotes",
        };
      }
    }
  } catch {}

  const fb = FALLBACK_QUOTES[Math.floor(Math.random() * FALLBACK_QUOTES.length)];
  return { ok: true, author: fb.author, body: fb.body, tags: [], source: "builtin" };
}
