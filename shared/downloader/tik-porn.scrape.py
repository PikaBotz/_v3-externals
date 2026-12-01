# "for:anya.v3:all@>=3.0.1"

import sys
import subprocess
import json
import re
import random


def log_err(msg):
    sys.stderr.write(f"[tik-porn.scrape.py] {msg}\n")
    sys.stderr.flush()


try:
    import requests
    from bs4 import BeautifulSoup
except ImportError:
    try:
        subprocess.check_call(
            [sys.executable, "-m", "pip", "install", "--no-cache-dir", "-q", "requests", "beautifulsoup4"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        import requests
        from bs4 import BeautifulSoup
    except Exception as e:
        log_err(f"Missing Python deps (requests/beautifulsoup4) and auto-install failed: {e}")
        sys.stdout.write("[]")
        sys.exit(0)


def get_file_size_stalker(session, url, referer="https://tik.porn/"):
    try:
        res = session.head(url, headers={"Referer": referer}, allow_redirects=True, timeout=6)
        content_length = res.headers.get("content-length") or res.headers.get("Content-Length")
        if content_length and content_length.isdigit():
            size_bytes = int(content_length)
            size_mb = size_bytes / (1024 * 1024)
            if size_mb >= 1024:
                return f"{size_mb / 1024:.2f} GB"
            return f"{size_mb:.2f} MB"
    except Exception:
        pass
    return "Unknown"


def extract_mp4_candidates(html_text, soup, base_url):
    raw_mp4_urls = []
    unescaped = html_text.replace("\\/", "/")

    mp4_pattern = r'https?://[^\s"\'<>\\]+\.mp4(?:[^\s"\'<>\\]*)?'
    raw_mp4_urls.extend(re.findall(mp4_pattern, unescaped, flags=re.IGNORECASE))

    for tag in soup.find_all(["source", "video"]):
        for attr in ("src", "data-src", "data-video-src"):
            val = tag.get(attr)
            if val:
                raw_mp4_urls.append(val)

    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
            items = data if isinstance(data, list) else [data]
            for obj in items:
                if isinstance(obj, dict) and obj.get("contentUrl"):
                    raw_mp4_urls.append(str(obj["contentUrl"]))
        except Exception:
            pass

    valid = []
    for candidate in raw_mp4_urls:
        cand = str(candidate).strip().rstrip("\\\"',)")
        if not cand:
            continue
        full_mp4 = cand if cand.startswith("http") else f"{base_url}/{cand.lstrip('/')}"
        clean_path = full_mp4.split("?")[0].lower()
        if clean_path.endswith(".mp4") and full_mp4 not in valid:
            valid.append(full_mp4)
    return valid


def fetch_listing(session, url):
    res = session.get(url, timeout=25)
    if res.status_code != 200:
        log_err(f"Listing HTTP {res.status_code} for {url}")
        return None
    low = res.text[:2500].lower()
    if "just a moment" in low or "cf-browser-verification" in low or "attention required! | cloudflare" in low:
        log_err(f"Cloudflare/anti-bot challenge blocked {url} (HTTP {res.status_code})")
        return None
    return res.text


def scrape_tik_porn(page=None, limit=1):
    if not page or str(page).lower() == "random":
        page_num = random.randint(1, 20)
    else:
        try:
            page_num = max(1, int(page))
        except ValueError:
            page_num = random.randint(1, 20)

    base_url = "https://tik.porn"
    candidate_pages = [f"{base_url}/page/{page_num}/"] if page_num > 1 else [f"{base_url}/"]
    if page_num > 1:
        candidate_pages.append(f"{base_url}/")

    session = requests.Session()
    session.headers.update({
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": f"{base_url}/",
    })

    try:
        html_text = None
        used_url = None
        for url in candidate_pages:
            html_text = fetch_listing(session, url)
            if html_text:
                used_url = url
                break

        if not html_text:
            sys.stdout.write("[]")
            return

        soup = BeautifulSoup(html_text, "html.parser")

        direct_mp4s = extract_mp4_candidates(html_text, soup, base_url)
        if direct_mp4s:
            random.shuffle(direct_mp4s)
            results = []
            for mp4_url in direct_mp4s[:limit]:
                results.append({
                    "size": get_file_size_stalker(session, mp4_url, referer=used_url),
                    "url": mp4_url,
                })
            sys.stdout.write(json.dumps(results, ensure_ascii=False))
            return

        video_links = []
        for link in soup.find_all("a", href=True):
            href = str(link.get("href") or "").strip()
            if any(seg in href for seg in ("/video/", "/v/", "/clip/")):
                full_url = href if href.startswith("http") else f"{base_url}/{href.lstrip('/')}"
                if full_url not in video_links:
                    video_links.append(full_url)

        if not video_links:
            title = soup.title.string.strip() if soup.title and soup.title.string else "no title"
            log_err(f"No video links or direct MP4s found on {used_url} (title='{title}', len={len(html_text)})")
            sys.stdout.write("[]")
            return

        random.shuffle(video_links)
        results = []

        for v_url in video_links[: max(limit * 3, 3)]:
            if len(results) >= limit:
                break
            try:
                v_res = session.get(v_url, timeout=25)
                if v_res.status_code != 200:
                    log_err(f"Video page HTTP {v_res.status_code} for {v_url}")
                    continue
                v_soup = BeautifulSoup(v_res.text, "html.parser")
                valid_mp4s = extract_mp4_candidates(v_res.text, v_soup, base_url)
                if not valid_mp4s:
                    log_err(f"No .mp4 URL found on video page {v_url}")
                    continue

                for mp4_url in valid_mp4s:
                    file_size = get_file_size_stalker(session, mp4_url, referer=v_url)
                    results.append({"size": file_size, "url": mp4_url})
                    if len(results) >= limit:
                        break
            except Exception as e:
                log_err(f"Error fetching video page {v_url}: {e}")

        sys.stdout.write(json.dumps(results, ensure_ascii=False))

    except Exception as e:
        log_err(f"Fatal scraper error: {e}")
        sys.stdout.write("[]")


if __name__ == "__main__":
    raw_config = sys.argv[1] if len(sys.argv) > 1 else "{}"
    try:
        config = json.loads(raw_config)
    except Exception:
        config = {}

    scrape_tik_porn(
        page=config.get("page", None),
        limit=config.get("limit", 1),
    )
