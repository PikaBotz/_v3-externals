// "for:anya.v3:all@>=3.0.1"

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Scrapes TikPorn video URLs and file sizes silently via the companion Python helper.
 * Includes a hard timeout so a stalled upstream request can never hang a worker.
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
    const rootDir = process.cwd();

    const venvCandidates = [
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
      stdio: ["ignore", "pipe", "ignore"],
    });

    let settled = false;
    let outputBuffer = "";

    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };

    const timer = setTimeout(() => {
      try { pyProcess.kill("SIGKILL"); } catch {}
      finish([]);
    }, timeoutMs);
    timer.unref?.();

    pyProcess.stdout.on("data", (data) => {
      outputBuffer += data.toString();
    });

    pyProcess.on("close", () => {
      try {
        const parsed = JSON.parse(outputBuffer.trim());
        finish(Array.isArray(parsed) ? parsed : []);
      } catch {
        finish([]);
      }
    });

    pyProcess.on("error", () => finish([]));
  });
}
