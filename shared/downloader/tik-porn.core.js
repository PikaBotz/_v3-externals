// "for:anya.v3:all@>=3.0.1"

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Scrapes TikPorn video URLs and file sizes via the companion Python helper.
 * Captures stderr and logs actionable diagnostics via `global.logIt` so failures
 * are never silent, while enforcing a hard process timeout.
 *
 * @param {Object} [options]
 * @param {number|string} [options.page="random"] - Specific page number or "random".
 * @param {number} [options.limit=1] - Number of video pages to parse.
 * @param {number} [options.timeoutMs=45000] - Hard process timeout in milliseconds.
 * @returns {Promise<Array<{size: string, url: string}>>}
 */
export async function getTikPornVideos(options = {}) {
  const { page = "random", limit = 1, timeoutMs = 45_000 } = options;

  return new Promise((resolve) => {
    const scriptPath = path.join(__dirname, "tik-porn.scrape.py");
    const rootDir = fs.existsSync(path.resolve(__dirname, "../../../package.json"))
      ? path.resolve(__dirname, "../../..")
      : process.cwd();

    if (!fs.existsSync(scriptPath)) {
      global.logIt?.error(`TikPorn scraper missing at ${scriptPath}`, { label: "[TIKPORN]" });
      return resolve([]);
    }

    const venvCandidates = [
      ...(process.env.VIRTUAL_ENV
        ? [
            path.join(process.env.VIRTUAL_ENV, "bin", "python"),
            path.join(process.env.VIRTUAL_ENV, "Scripts", "python.exe"),
          ]
        : []),
      "/opt/venv/bin/python",
      "/opt/venv/bin/python3",
      path.join(rootDir, "python_runtime", "bin", "python"),
      path.join(rootDir, "python_runtime", "bin", "python3"),
      path.join(rootDir, "python_runtime", "python"),
      path.join(rootDir, "python_runtime", "python.exe"),
      path.join(rootDir, "python_runtime", "Scripts", "python.exe"),
      path.join(rootDir, ".venv", "bin", "python"),
      path.join(rootDir, "venv", "bin", "python"),
    ];

    let pythonBin = process.platform === "win32" ? "python" : "python3";
    for (const candidate of venvCandidates) {
      if (fs.existsSync(candidate)) {
        pythonBin = candidate;
        break;
      }
    }

    const jsonConfig = JSON.stringify({ page, limit });
    const pyProcess = spawn(pythonBin, [scriptPath, jsonConfig], {
      cwd: rootDir,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let settled = false;
    let outputBuffer = "";
    let stderrBuffer = "";

    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };

    const timer = setTimeout(() => {
      try { pyProcess.kill("SIGKILL"); } catch {}
      global.logIt?.error(
        `TikPorn scraper timed out after ${timeoutMs}ms (python=${pythonBin})${stderrBuffer.trim() ? ` | stderr: ${stderrBuffer.trim().slice(0, 400)}` : ""}`,
        { label: "[TIKPORN]" },
      );
      finish([]);
    }, timeoutMs);
    timer.unref?.();

    pyProcess.stdout.on("data", (data) => {
      outputBuffer += data.toString();
    });

    pyProcess.stderr.on("data", (data) => {
      if (stderrBuffer.length < 4000) stderrBuffer += data.toString();
    });

    pyProcess.on("close", (code) => {
      const errText = stderrBuffer.trim();
      if (code !== 0) {
        global.logIt?.error(
          `TikPorn scraper exited with code ${code} (python=${pythonBin})${errText ? `: ${errText.slice(0, 500)}` : ""}`,
          { label: "[TIKPORN]" },
        );
        return finish([]);
      }

      const raw = outputBuffer.trim();
      try {
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [];
        if (list.length === 0) {
          global.logIt?.warn(
            `TikPorn returned 0 videos${errText ? ` | details: ${errText.slice(0, 500)}` : ""}`,
            { label: "[TIKPORN]" },
          );
        }
        finish(list);
      } catch (parseErr) {
        global.logIt?.error(
          `TikPorn invalid JSON output: ${parseErr.message} | stdout="${raw.slice(0, 200)}"${errText ? ` | stderr="${errText.slice(0, 300)}"` : ""}`,
          { label: "[TIKPORN]" },
        );
        finish([]);
      }
    });

    pyProcess.on("error", (err) => {
      global.logIt?.error(
        `TikPorn failed to spawn Python (${pythonBin}): ${err?.message || err}`,
        { label: "[TIKPORN]" },
      );
      finish([]);
    });
  });
}
