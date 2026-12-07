// "for:anya.v3:all@>=3.0.1"

const BASE_URL = "https://tik.porn";
const BROWSERLESS_BASE_URL =
  process.env.BROWSERLESS_URL || "https://production-sfo.browserless.io";
const BROWSERLESS_TOKEN =
  process.env.BROWSERLESS_TOKEN || "2VlW90KS3criQaS593289ee8a562bba9a567360b7538db9e6";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const EXPIRY_SAFETY_MARGIN_MS = 5 * 60_000;

// In-memory video pools keyed by feed target (e.g. "home", "q:solo")
const feedPools = new Map();

// Runs server-side on Browserless (/function): extracts __NEXT_DATA__ immediately on domcontentloaded
// and only clicks the 18+ gate / fetches apiv2 getnextvideos if more clips are requested.
const REMOTE_SCRAPER_FN = `
export default async ({ page, context }) => {
  const { startUrl, minNeeded = 1, userAgent, timeoutMs = 35000 } = context || {};
  const deadline = Date.now() + timeoutMs;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const byId = new Map();
  const pendingApi = [];

  function ingestVideo(v) {
    if (!v || typeof v !== "object") return;
    const mp4 =
      (v.source && typeof v.source.src === "string" && v.source.src) ||
      (Array.isArray(v.sources) &&
        v.sources.find((s) => s && (s.type === "video/mp4" || /\\.mp4(\\?|$)/i.test(s.src || "")))?.src) ||
      null;
    const hdMp4 = typeof v.downloadLink === "string" ? v.downloadLink : null;
    if (!mp4 && !hdMp4) return;

    const id = String(v.id ?? mp4 ?? hdMp4);
    if (byId.has(id)) return;

    byId.set(id, {
      id: v.id ?? null,
      mp4: mp4 || hdMp4,
      hdMp4: hdMp4 || mp4,
      title: v.metadata?.title || v.texts?.profile?.user?.default?.text || null,
      durationSec: Number(v.duration) || 0,
      isoDuration: v.metadata?.duration || null,
      poster: v.poster || v.metadata?.thumbnail || null,
      creator: v.user?.name || null,
      action: v.action?.name || null,
      pagePath: v.basePath || (v.id ? "/video/" + v.id : null),
      likes: Number(v.likes) || 0,
      views: Number(v.views) || 0,
    });
  }

  function scanObject(obj, depth = 0, seen = new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 5 || seen.has(obj)) return;
    seen.add(obj);

    if (Array.isArray(obj)) {
      for (const item of obj) {
        if (item && typeof item === "object" && (item.source?.src || item.downloadLink || Array.isArray(item.sources))) {
          ingestVideo(item);
        } else {
          scanObject(item, depth + 1, seen);
        }
      }
      return;
    }

    if (obj.source?.src || obj.downloadLink) ingestVideo(obj);
    for (const val of Object.values(obj)) {
      if (val && typeof val === "object") scanObject(val, depth + 1, seen);
    }
  }

  await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true });
  if (userAgent) await page.setUserAgent(userAgent);

  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const type = req.resourceType();
    const url = req.url();
    if (
      type === "image" ||
      type === "font" ||
      type === "media" ||
      type === "stylesheet" ||
      /googletagmanager|yandex|google-analytics|doubleclick|wstats\\.slashed\\.cloud/i.test(url)
    ) {
      return req.abort().catch(() => {});
    }
    return req.continue().catch(() => {});
  });

  page.on("response", (res) => {
    const url = res.url();
    if (url.includes("apiv2.tik.porn/getnextvideos") || url.includes("apiv2.tik.porn/getvideos")) {
      pendingApi.push(
        res
          .json()
          .then((payload) => scanObject(payload))
          .catch(() => {})
      );
    }
  });

  const navTimeout = Math.max(8000, Math.min(25000, deadline - Date.now()));
  const mainRes = await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: navTimeout });

  const nextData = await page.evaluate(() => {
    const el = document.getElementById("__NEXT_DATA__");
    if (!el || !el.textContent) return null;
    try {
      return JSON.parse(el.textContent);
    } catch {
      return null;
    }
  });

  const pp = nextData?.props?.pageProps || {};
  for (const list of [
    pp.videos?.data,
    pp.initialRelatedVideos?.data,
    pp.initialProfileVideos?.data,
    pp.firstVideo ? [pp.firstVideo] : null,
  ]) {
    if (Array.isArray(list)) {
      for (const item of list) ingestVideo(item);
    }
  }
  if (byId.size === 0) scanObject(pp);

  // Only interact with the page if caller asked for more clips than __NEXT_DATA__ already provided
  if (byId.size < minNeeded && Date.now() < deadline - 4000) {
    await page
      .evaluate(() => {
        const btns = [...document.querySelectorAll("button, a, [role=button]")];
        const match = btns.find((el) =>
          /^(enter|i am 18|18\\+|yes|agree|accept|continue)/i.test((el.textContent || "").trim())
        );
        if (match) match.click();
      })
      .catch(() => {});

    for (let i = 0; i < 4; i++) {
      if (byId.size >= minNeeded || Date.now() > deadline - 3000) break;
      await sleep(1200);
      await Promise.allSettled(pendingApi.splice(0));
      if (byId.size >= minNeeded) break;
      await page.keyboard.press("ArrowDown").catch(() => {});
      await page.mouse.wheel({ deltaY: 800 }).catch(() => {});
    }
  }

  await Promise.allSettled(pendingApi);

  return {
    status: mainRes ? mainRes.status() : null,
    title: await page.title().catch(() => "unknown"),
    videos: [...byId.values()],
  };
};
`;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Unknown";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(2)} MB`;
}

function parseIsoDurationSeconds(iso) {
  if (!iso) return 0;
  const m = /PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?/i.exec(iso);
  if (!m) return 0;
  return (
    parseFloat(m[1] || "0") * 3600 +
    parseFloat(m[2] || "0") * 60 +
    parseFloat(m[3] || "0")
  );
}

function extractExpiryMs(url) {
  if (!url) return Date.now() + 30 * 60_000;
  const qMatch = url.match(/[?&]expires=(\d{9,11})/i);
  if (qMatch) return Number(qMatch[1]) * 1000;
  const pMatch = url.match(/\/videos\/[^/]+\/[^/]+\/(\d{9,11})\//i);
  if (pMatch) return Number(pMatch[1]) * 1000;
  return Date.now() + 30 * 60_000;
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function getFileSize(url, referer = `${BASE_URL}/`) {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      headers: {
        "User-Agent": USER_AGENT,
        Referer: referer,
        Origin: BASE_URL,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(6_000),
    });
    const len = Number(res.headers.get("content-length"));
    return formatBytes(len);
  } catch {
    return "Unknown";
  }
}

function buildTarget({ query, tag, action }) {
  if (query) {
    const q = String(query).trim();
    return { key: `q:${q.toLowerCase()}`, url: `${BASE_URL}/?s=${encodeURIComponent(q)}` };
  }
  if (tag) {
    const t = String(tag).trim().replace(/^#/, "");
    return { key: `t:${t.toLowerCase()}`, url: `${BASE_URL}/tag/${encodeURIComponent(t)}` };
  }
  if (action) {
    const a = String(action).trim();
    return { key: `a:${a.toLowerCase()}`, url: `${BASE_URL}/action/${encodeURIComponent(a)}` };
  }
  return { key: "home", url: `${BASE_URL}/` };
}

function pruneExpired(list) {
  const cutoff = Date.now() + EXPIRY_SAFETY_MARGIN_MS;
  return list.filter((item) => item.expiresAt > cutoff);
}

async function fetchBatchFromBrowserless(startUrl, minNeeded, timeoutMs) {
  const endpoint = new URL("/function", BROWSERLESS_BASE_URL);
  endpoint.searchParams.set("token", BROWSERLESS_TOKEN);
  endpoint.searchParams.set("stealth", "true");
  endpoint.searchParams.set("timeout", String(timeoutMs));

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: REMOTE_SCRAPER_FN,
      context: {
        startUrl,
        minNeeded,
        userAgent: USER_AGENT,
        timeoutMs: Math.max(12_000, timeoutMs - 5_000),
      },
    }),
    signal: AbortSignal.timeout(timeoutMs + 5_000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Browserless HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const data = await res.json();
  if (!Array.isArray(data?.videos) || data.videos.length === 0) {
    global.logIt?.warn(
      `TikPorn returned 0 videos from ${startUrl} (status=${data?.status}, title="${data?.title || "unknown"}")`,
      { label: "[TIKPORN]" },
    );
    return [];
  }

  return data.videos.map((v) => ({
    ...v,
    duration: v.durationSec || Math.round(parseIsoDurationSeconds(v.isoDuration)),
    expiresAt: extractExpiryMs(v.mp4 || v.hdMp4),
  }));
}

/**
 * Scrapes direct Tik.Porn H.264 MP4 URLs and file sizes via Browserless + Next.js __NEXT_DATA__.
 * Uses an in-memory expiring pool so repeated random calls avoid extra Browserless API calls.
 */
export async function getTikPornVideos(options = {}) {
  const {
    page = "random",
    limit = 1,
    quality = "sd",
    query,
    tag,
    action,
    useCache = true,
    timeoutMs = 45_000,
  } = options;

  const targetCount = Math.max(1, Number(limit) || 1);
  const isRandom = String(page).toLowerCase() === "random";
  const pageOffset = isRandom ? 0 : Math.max(0, (Number(page) || 1) - 1);
  const target = buildTarget({ query, tag, action });

  try {
    let selected = [];

    if (useCache && isRandom) {
      let pool = pruneExpired(feedPools.get(target.key) || []);
      if (pool.length < targetCount) {
        const fresh = await fetchBatchFromBrowserless(target.url, targetCount, timeoutMs);
        const existingIds = new Set(pool.map((v) => String(v.id ?? v.mp4)));
        for (const item of fresh) {
          const key = String(item.id ?? item.mp4);
          if (!existingIds.has(key)) pool.push(item);
        }
        shuffleInPlace(pool);
      }
      selected = pool.splice(0, targetCount);
      feedPools.set(target.key, pool);
    } else {
      const minNeeded = pageOffset + targetCount;
      const fresh = await fetchBatchFromBrowserless(target.url, minNeeded, timeoutMs);
      if (isRandom) shuffleInPlace(fresh);
      selected = fresh.slice(pageOffset, pageOffset + targetCount);
    }

    if (selected.length === 0) return [];

    return await Promise.all(
      selected.map(async (item) => {
        const chosenUrl = quality === "hd" ? item.hdMp4 : item.mp4;
        const size = await getFileSize(chosenUrl, target.url);
        return {
          size,
          url: chosenUrl,
          hdUrl: item.hdMp4,
          id: item.id,
          title: item.title,
          duration: item.duration,
          poster: item.poster,
          creator: item.creator,
          pageUrl: item.pagePath ? `${BASE_URL}${item.pagePath}` : null,
        };
      }),
    );
  } catch (err) {
    global.logIt?.error(`TikPorn scraper failed: ${err?.message || err}`, {
      label: "[TIKPORN]",
    });
    return [];
  }
}

export function clearTikPornCache() {
  feedPools.clear();
}
