# _v3-externals

Official multi-platform external plugin store, shared backend helpers, and remote asset registry for **AnyaBotV3** (WhatsApp + Telegram bot framework).

### Stack
- **Languages:** JavaScript (ESM, primary), Python (helper scrapers/scripts)
- **Runtime:** Node.js `20.x–25.x` (`AnyaBotV3 >= 3.1.0`)
- **Distribution:** Consumed directly at runtime by `core/plugins.external.js` via GitHub Raw URLs

---

## Repository Structure

```text
_v3-externals/
├── plugins/
│   ├── wa/                        # WhatsApp plugins (// "for:anya.v3:wa@>=3.1.0")
│   │   ├── arcade/towers.js       # 8-floor tower climbing game
│   │   ├── downloader/tikporn.js  # Short NSFW video fetcher (respects group.nsfw)
│   │   └── fun/checkgcfun.js      # 40 group fun check commands
│   ├── tg/                        # Telegram plugins with HTML + inline buttons (// "for:anya.v3:tg@>=3.1.0")
│   │   ├── arcade/towers.js       # Interactive inline-button Towers game
│   │   ├── downloader/tikporn.js  # Short NSFW video fetcher with URL fallback
│   │   └── fun/checkgcfun.js      # 40 group fun check commands (reply/@user/random)
│   └── all/                       # Universal single-file plugins (// "for:anya.v3:all@>=3.0.1")
├── shared/                        # Pure backend helpers shared across WA & TG (installed to plugins/shared/)
│   ├── arcade/towers.core.js      # Board, multiplier & render logic for Towers
│   ├── downloader/
│   │   ├── tik-porn.core.js       # Node wrapper with 45s timeout for Python scraper
│   │   └── tik-porn.scrape.py     # Python scraper (requests + BeautifulSoup, --no-cache-dir)
│   └── fun/checkgcfun.core.js     # Deduplicated 40-command catalog & character traits
├── storage/                       # Remaining remote canvas image assets fetched by AnyaBotV3 (DO NOT MOVE)
├── pluginStore.json               # Multi-platform + SemVer store catalog (DO NOT MOVE)
├── bannedUsers.json               # Remote user blocklist fetched by wa/server.js (DO NOT MOVE)
├── latest_version.txt             # Remote version reference fetched by index.js (DO NOT MOVE)
└── README.md
```

> **Important:** Never rename or move `pluginStore.json`, `bannedUsers.json`, `latest_version.txt`, or `storage/` — AnyaBotV3 fetches them from fixed root URLs. The large loli-license net texture and the iPhone UI icon assets were removed from `storage/`; AnyaBotV3 now draws the net mesh procedurally in `services/canvas/maker/loliLicense.js`. (`latest_version.txt` is retained for legacy installs; `v3.1.0+` reads release metadata from Cloudflare R2 `manifest.json`.) The `_test/` reference plugins and `shared/_test.helper.js` were also removed.

---

## Available Plugins

| Plugin | Category | Platforms | Min Bot Version | Shared Helper(s) | Commands |
| --- | --- | --- | --- | --- | --- |
| **Towers** (`towers.js`) | `arcade` | `🌐 WA • TG` | `v3.1.0+` | `shared/arcade/towers.core.js` | `towers` (`tower`) |
| **Group Fun Checks** (`checkgcfun.js`) | `fun` | `🌐 WA • TG` | `v3.1.0+` | `shared/fun/checkgcfun.core.js` | 40 commands (`gaycheck`…`charactercheck`) |
| **TikPorn** (`tikporn.js`) | `nsfw` | `🌐 WA • TG` | `v3.1.0+` | `shared/downloader/tik-porn.core.js`, `tik-porn.scrape.py` | `tikporn` (`tiktokporn`, `porntik`, `tporn`, `pornt`) |

---

## How It Works

1. **Multi-Platform Discovery (`pluginStore.json`):** Each logical plugin has one entry with a `platforms` map (`WA`, `TG`, or `ALL`) and SemVer requirements (`minVersion`, `maxVersion`, or `versions[]`). Running `storep` automatically filters to plugins compatible with the current platform and bot version, displays badges (`🟢 WA`, `🔵 TG`, `🌐 WA • TG`, `🌐 ALL`, `vX.Y.Z+`), and locks incompatible entries.
2. **Mandatory File Headers & SemVer Gating:** Before writing any file to disk, `ExternalPluginManager` verifies the file header for platform match and SemVer compatibility against `Cg.VERSION`.
3. **Isolated Per-Platform Storage & Reference-Counted Shared Helpers:**
   - WhatsApp plugins install to `plugins/wa/externalPlugins/` (tracked in `PLUGINS.WA`).
   - Telegram plugins install to `plugins/tg/externalPlugins/` (tracked in `PLUGINS.TG`).
   - Shared helpers declared in `export const install` install to `plugins/shared/`. Uninstalling a plugin on Telegram never deletes it from WhatsApp, and shared helpers remain on disk until **no** plugin on any platform references them.
4. **Install & Uninstall Command Reporting:**
   - After installing plugin(s), the bot lists every newly installed command in a numbered list (`1. cmd1`, `2. cmd2`, `3. cmd3`, …).
   - After uninstalling plugin(s), the bot lists every command that was removed in the same numbered format.
5. **Safe Boot-Sync (`syncFromDatabase`):** On startup (including fresh/wiped containers), each gateway re-syncs persisted plugins from `PLUGINS.WA` / `PLUGINS.TG`. If a remote plugin bumps its `minVersion` above the bot's `Cg.VERSION`:
   - **Normal restart (working local copy exists):** keeps the local file untouched (`VERSION_KEPT_LOCAL`) and notifies the owner to update.
   - **Fresh container (no local file):** pauses the DB entry (`paused: true`) without crashing boot and automatically resumes once the bot updates.

---

## Plugin Authoring Guide

### 1. Mandatory File Header
Every JavaScript and Python file (including helpers in `shared/`) must include a platform header at the top:

```js
// "for:anya.v3:wa@>=3.0.1"           // WhatsApp only, AnyaBot >= 3.0.1
// "for:anya.v3:tg@>=3.0.1"           // Telegram only, AnyaBot >= 3.0.1
// "for:anya.v3:wa,tg@>=3.1.0"        // WhatsApp & Telegram, AnyaBot >= 3.1.0
// "for:anya.v3:all@>=3.0.1,<4.0.0"   // Universal / shared helper, 3.0.1 to <4.0.0
```

Python helpers use `#` instead of `//`:
```python
# "for:anya.v3:all@>=3.0.1"
```

### 2. Subpath Imports & Shared Dependencies
Always use AnyaBotV3's direct subpath imports (`#core/*`, `#services/*`, `#wa/*`, `#tg/*` — legacy `#lib/index.js` was retired in `v3.1.0`) so external plugins work cleanly from `plugins/<platform>/externalPlugins/`:

```js
// "for:anya.v3:tg@>=3.1.0"

import { cmd } from "#core/plugins.js";
import { cooldownForSpecificCommands } from "#core/cooldown.js";
import { Leveling } from "#core/leveling/index.js";
import { H, withSummoner, cbReplyParams } from "#tg/utils.js";
import { TowersLogic } from "../../shared/arcade/towers.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/arcade/towers.core.js",
      path: "plugins/shared/arcade/towers.core.js",
    },
  ],
};
```

### 3. Registering in `pluginStore.json`

```json
{
  "id": "towers",
  "name": "Towers",
  "owner": "PikaBotz",
  "type": "command",
  "category": "arcade",
  "minVersion": "3.0.1",
  "desc": "Climb the 8-floor tower! Pick safe doors to multiply your money, but avoid the bombs.",
  "platforms": {
    "WA": "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/plugins/wa/arcade/towers.js",
    "TG": {
      "url": "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/plugins/tg/arcade/towers.js",
      "minVersion": "3.0.1"
    }
  }
}
```

Optional multi-version fallback (`versions[]`) when pushing a breaking update to an existing plugin:
```json
"TG": {
  "versions": [
    {
      "minVersion": "3.2.0",
      "url": "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/plugins/tg/arcade/towers.js"
    },
    {
      "minVersion": "3.0.1",
      "url": "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/legacy/v3.0/tg/towers.js"
    }
  ]
}
```
