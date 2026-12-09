/**
 * Render every skill example that has `assets/index.html` in a real WebGPU browser and check that it
 * draws something without errors. One browser instance is reused for all examples.
 *
 * Env: SMOKE_CHANNEL (default "chrome"; "chromium" or "headless-shell" for Playwright's builds), SMOKE_TIMEOUT_MS (default
 * 20000; software rendering in CI is much slower), SMOKE_SWIFTSHADER=1 for
 * GPU-less Linux CI.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { PNG } from "pngjs";
import { createServer } from "vite";
import { loadSkills } from "@babylon-skills/shared";
import { relPath, repoRoot } from "./lib/output.ts";

const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? 20_000);
const outDir = join(repoRoot, ".cache", "smoke");
mkdirSync(outDir, { recursive: true });

const targets = loadSkills(join(repoRoot, "skills")).skills.filter((s) => existsSync(join(s.dir, "assets", "index.html")));
const args = ["--enable-unsafe-webgpu"];
// Same software-Vulkan setup as Babylon Lite's own Linux CI (see the lite-testing skill).
if (process.env.SMOKE_SWIFTSHADER === "1") {
    args.push(
        "--enable-features=Vulkan",
        "--use-vulkan=swiftshader",
        "--use-angle=swiftshader",
        "--use-webgpu-adapter=swiftshader",
        "--disable-vulkan-surface",
        "--disable-vulkan-fallback-to-gl-for-testing",
        "--ignore-gpu-blocklist",
    );
}

let browser: Browser | undefined;
let failures = 0;
let adapterLogged = false;
try {
    // "headless-shell" selects Playwright's chrome-headless-shell, whose screenshots of WebGPU canvases are reliable in CI.
    const channel = process.env.SMOKE_CHANNEL ?? "chrome";
    browser = await chromium.launch({ channel: channel === "headless-shell" ? undefined : channel, headless: true, args });
    const context = await browser.newContext({ viewport: { width: 640, height: 480 } });
    for (const skill of targets) {
        const root = join(skill.dir, "assets");
        const server = await createServer({ root, configFile: false, logLevel: "error", server: { port: 0, strictPort: false } });
        await server.listen();
        const url = server.resolvedUrls?.local[0];
        const page = await context.newPage();
        const errors: string[] = [];
        // Warnings carry WebGPU validation messages; print them only when an example fails.
        const warnings: string[] = [];
        page.on("console", (m) => {
            const text = String(m.text() ?? "");
            if (m.type() === "error" && !text.startsWith("Failed to load resource")) errors.push(text);
            else if (m.type() === "warning") warnings.push(text.slice(0, 300));
        });
        page.on("pageerror", (e) => void errors.push(e.message));
        page.on("response", (r) => void (r.status() >= 400 && !r.url().endsWith("/favicon.ico") && errors.push(`HTTP ${r.status()} ${r.url()}`)));
        try {
            if (!url) throw new Error("Vite did not report a URL");
            await page.goto(url);
            const adapter = await page.evaluate(async () => {
                const a = "gpu" in navigator ? await navigator.gpu.requestAdapter() : null;
                return a ? `${a.info.vendor || "?"}/${a.info.architecture || "?"}` : null;
            });
            if (!adapter) throw new Error("This browser has no WebGPU adapter; try SMOKE_SWIFTSHADER=1 or a GPU machine.");
            if (!adapterLogged) {
                console.log(`WebGPU adapter: ${adapter}`);
                adapterLogged = true;
            }
            const started = Date.now();
            const coverage = await waitForDrawing(page, skill.dirName, () => errors.length > 0);
            if (errors.length) throw new Error(errors.join("\n"));
            console.log(`ok    ${skill.dirName}  (${(coverage * 100).toFixed(1)}% of the canvas differs from the background, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
        } catch (error) {
            failures++;
            console.error(`FAIL  ${skill.dirName}  ${(error as Error).message}`);
            for (const w of warnings.slice(0, 5)) console.error(`      warning: ${w}`);
        } finally {
            await page.close();
            await server.close();
        }
    }
} finally {
    await browser?.close();
}

console.log(`Smoke-tested ${targets.length} example(s); screenshots in ${relPath(outDir)}. ${failures} failure(s).`);
if (failures) process.exit(1);

/** Poll canvas screenshots until a meaningful share of pixels differs from the corner (background) pixel. */
async function waitForDrawing(page: import("playwright").Page, name: string, aborted: () => boolean): Promise<number> {
    const canvas = page.locator("canvas").first();
    const deadline = Date.now() + TIMEOUT_MS;
    let coverage = 0;
    while (Date.now() < deadline && !aborted()) {
        let buffer = await canvas.screenshot();
        coverage = differingShare(PNG.sync.read(buffer));
        if (coverage <= 0.01) {
            // Chromium's new headless mode can return a blank page screenshot of a WebGPU canvas on Linux CI
            // while the canvas itself holds the frame, so also read the canvas pixels directly.
            const dataUrl = await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL("image/png"));
            const comma = dataUrl.indexOf(",");
            if (comma !== -1) {
                const direct = Buffer.from(dataUrl.slice(comma + 1), "base64");
                const directCoverage = differingShare(PNG.sync.read(direct));
                if (directCoverage > coverage) [buffer, coverage] = [direct, directCoverage];
            }
        }
        if (coverage > 0.01) {
            writeFileSync(join(outDir, `${name}.png`), buffer);
            return coverage;
        }
        await page.waitForTimeout(250);
    }
    if (aborted()) return coverage;
    throw new Error(`Nothing was drawn within ${TIMEOUT_MS} ms (${(coverage * 100).toFixed(2)}% of pixels differ from the background).`);
}

function differingShare(png: PNG): number {
    const { data, width, height } = png;
    const [r0, g0, b0] = [data[0]!, data[1]!, data[2]!];
    let differing = 0;
    for (let i = 0; i < width * height * 4; i += 4) {
        if (Math.abs(data[i]! - r0) + Math.abs(data[i + 1]! - g0) + Math.abs(data[i + 2]! - b0) > 24) differing++;
    }
    return differing / (width * height);
}
