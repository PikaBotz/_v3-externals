// "for:anya.v3:all@>=3.1.0"

const REQUEST_TIMEOUT_MS = 9_000;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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

export const SHAYARI_CATEGORIES = Object.freeze([
  { id: "love", label: "Love", icon: "❤️" },
  { id: "sad", label: "Sad", icon: "💔" },
  { id: "pyar", label: "Pyar", icon: "💕" },
  { id: "dosti", label: "Dosti", icon: "🤝" },
  { id: "dard", label: "Dard", icon: "🥀" },
  { id: "hindi-jokes", label: "Hindi Jokes", icon: "😂" },
]);

export const VALID_SHAYARI_TYPES = Object.freeze(SHAYARI_CATEGORIES.map((c) => c.id));

const FALLBACK_SHAYARI = {
  love: [
    { title: "Khamosh Mohabbat", lines: "Teri muskaan mein meri duniya basti hai,\nHar dua mein bas teri hi khushi milti hai." },
    { title: "Dil Ki Baat", lines: "Lafzon se zyada teri aankhein bol jaati hain,\nKhamoshi mein bhi saari baatein khol jaati hain." },
  ],
  sad: [
    { title: "Adhoori Kahani", lines: "Waqt badal gaya aur log bhi badal gaye,\nJo kabhi apne the aaj ajnabi ban gaye." },
    { title: "Khamosh Shaam", lines: "Muskurane ki aadat ne sab chhupa liya,\nWarna andar se toh hum bhi toot chuke the." },
  ],
  pyar: [
    { title: "Sacha Pyar", lines: "Pyar woh nahi jo duniya ko dikhaya jaaye,\nPyar woh hai jo dil se nibhaya jaaye." },
    { title: "Tera Saath", lines: "Manzil chahe jitni bhi door kyun na ho,\nTera haath ho toh har safar aasaan lagta hai." },
  ],
  dosti: [
    { title: "Yaar Anmol", lines: "Dosti woh rishta hai jo waqt ke saath aur gehra hota hai,\nHar mushkil mein ek sacha dost hi sahara hota hai." },
    { title: "Sacche Dost", lines: "Duniya ki bheed mein kuch log khaas hote hain,\nDoor rehkar bhi hamesha dil ke paas hote hain." },
  ],
  dard: [
    { title: "Dil Ka Dard", lines: "Dard sabko hota hai par har koi dikhata nahi,\nKuch zakhm aise hote hain jo waqt bhi mitata nahi." },
    { title: "Khamosh Aansoo", lines: "Shikayat kis se karein jab apno ne hi dil toda,\nKhamoshi ko hi ab apna humsafar bana liya." },
  ],
  "hindi-jokes": [
    { title: "Exam Motivation", lines: "Teacher: Kal homework kyun nahi kiya?\nStudent: Sir light chali gayi thi.\nTeacher: Toh mombatti jala lete!\nStudent: Maachis mandir mein rakhi thi, aur main nahaya nahi tha!" },
    { title: "Subah Ka Alarm", lines: "Subah alarm bajte hi dil kehta hai:\nBas 5 minute aur... aur phir seedha 2 ghante baad aankh khulti hai!" },
  ],
};

export function normalizeShayariType(input) {
  const raw = String(input || "").trim().toLowerCase().replace(/^--/, "");
  if (!raw) return null;
  if (raw === "random" || raw === "any") {
    return VALID_SHAYARI_TYPES[Math.floor(Math.random() * VALID_SHAYARI_TYPES.length)];
  }
  if (raw === "jokes" || raw === "joke" || raw === "hindijokes") return "hindi-jokes";
  if (raw === "pyaar") return "pyar";
  if (raw === "friendship" || raw === "dost") return "dosti";
  return VALID_SHAYARI_TYPES.includes(raw) ? raw : null;
}

export function getShayariMeta(type) {
  return SHAYARI_CATEGORIES.find((c) => c.id === type) || SHAYARI_CATEGORIES[0];
}

function parseMaxPage(html) {
  const nums = [];
  for (const m of String(html || "").matchAll(/class=["'][^"']*page-numbers[^"']*["'][^>]*>(\d+)<\//gi)) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n) && n > 0) nums.push(n);
  }
  return nums.length ? Math.max(...nums) : 1;
}

function parseArticles(html) {
  const list = [];
  const blocks = String(html || "").split(/<div[^>]+class=["'][^"']*\barticle\b[^"']*["'][^>]*>/i).slice(1);
  for (const blk of blocks) {
    const titleMatch = blk.match(/<h4[^>]+class=["'][^"']*\bst\b[^"']*["'][^>]*>([\s\S]*?)<\/h4>/i);
    const shairMatch = blk.match(/<div[^>]+class=["'][^"']*\bshair\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (!shairMatch) continue;
    const pLines = [];
    for (const pm of shairMatch[1].matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) {
      const cleaned = decodeHtml(pm[1].replace(/<br\s*\/?>/gi, "\n"));
      if (cleaned) pLines.push(cleaned);
    }
    const lines = pLines.join("\n").trim();
    const title = decodeHtml(titleMatch?.[1] || "").trim() || "Shayari";
    if (lines) list.push({ title, lines });
  }
  return list;
}

export async function fetchShayari(rawType, { fetchImpl = fetch, excludeText = "" } = {}) {
  const type = normalizeShayariType(rawType);
  if (!type) {
    return { ok: false, invalidType: true, error: `Choose a valid category: ${VALID_SHAYARI_TYPES.join(", ")}` };
  }

  const meta = getShayariMeta(type);
  const headers = { "User-Agent": BROWSER_UA, Accept: "text/html,application/xhtml+xml" };

  try {
    const indexRes = await fetchImpl(`https://shayari.net/${type}`, {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (indexRes.ok) {
      const indexHtml = await indexRes.text();
      const maxPage = Math.min(25, Math.max(1, parseMaxPage(indexHtml)));
      const page = Math.max(1, Math.floor(Math.random() * maxPage) + 1);
      let targetHtml = indexHtml;
      if (page > 1) {
        const pageRes = await fetchImpl(`https://shayari.net/${type}/page/${page}/`, {
          headers,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (pageRes.ok) targetHtml = await pageRes.text();
      }
      const items = parseArticles(targetHtml);
      if (items.length > 0) {
        const prevNorm = String(excludeText || "").toLowerCase();
        const fresh = prevNorm ? items.filter((it) => !prevNorm.includes(it.lines.toLowerCase())) : items;
        const pool = fresh.length ? fresh : items;
        const picked = pool[Math.floor(Math.random() * pool.length)];
        return { ok: true, type, meta, title: picked.title, lines: picked.lines, source: "shayari.net" };
      }
    }
  } catch {}

  const rawPool = FALLBACK_SHAYARI[type] || FALLBACK_SHAYARI.love;
  const prevNorm = String(excludeText || "").toLowerCase();
  const freshPool = prevNorm ? rawPool.filter((it) => !prevNorm.includes(it.lines.toLowerCase())) : rawPool;
  const pool = freshPool.length ? freshPool : rawPool;
  const picked = pool[Math.floor(Math.random() * pool.length)];
  return { ok: true, type, meta, title: picked.title, lines: picked.lines, source: "builtin" };
}
