/**
 * Diagnose headless WebGPU in CI: for several Chromium flag sets, load the lite-getting-started example and
 * report the adapter, rendered frames, and whether pixels show up via a page screenshot or canvas.toDataURL.
 * Run manually with the "WebGPU probe" workflow.
 */
import { join } from "node:path";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { createServer } from "vite";
import { repoRoot } from "./lib/output.ts";

const base = ["--enable-unsafe-webgpu"];
const sets: Record<string, string[]> = {
    "smoke-current": [...base, "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--use-angle=swiftshader", "--use-webgpu-adapter=swiftshader", "--disable-vulkan-surface", "--disable-vulkan-fallback-to-gl-for-testing", "--ignore-gpu-blocklist"],
    "lite-ci": [...base, "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--use-angle=swiftshader", "--disable-vulkan-fallback-to-gl-for-testing", "--ignore-gpu-blocklist"],
    "no-surface-flag": [...base, "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--use-angle=swiftshader", "--use-webgpu-adapter=swiftshader", "--ignore-gpu-blocklist"],
    "unsafe-swiftshader": [...base, "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--use-webgpu-adapter=swiftshader", "--ignore-gpu-blocklist"],
    "angle-vulkan": [...base, "--enable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE", "--use-angle=vulkan", "--use-vulkan=swiftshader", "--use-webgpu-adapter=swiftshader", "--ignore-gpu-blocklist"],
    "adapter-only": [...base, "--use-webgpu-adapter=swiftshader"],
};

const share = (buf: Buffer): string => {
    const p = PNG.sync.read(buf);
    const d = p.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - d[0]!) + Math.abs(d[i + 1]! - d[1]!) + Math.abs(d[i + 2]! - d[2]!) > 24) n++;
    return `${((n / (p.width * p.height)) * 100).toFixed(1)}%`;
};

const server = await createServer({ root: join(repoRoot, "skills", "lite-getting-started", "assets"), configFile: false, logLevel: "error", server: { port: 0 } });
await server.listen();
const url = server.resolvedUrls!.local[0]!;
for (const [name, args] of Object.entries(sets)) {
    for (const channel of ["chromium", undefined]) {
        const label = `${name} / ${channel ?? "headless-shell"}`;
        try {
            const browser = await chromium.launch({ channel, headless: true, args });
            const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
            const warnings: string[] = [];
            page.on("console", (m) => void (m.type() !== "log" && m.type() !== "debug" && warnings.push(`${m.type()}: ${m.text().slice(0, 160)}`)));
            page.on("pageerror", (e) => void warnings.push(`pageerror: ${e.message.slice(0, 160)}`));
            await page.goto(url);
            await page.waitForTimeout(8000);
            // A string keeps the bundler from injecting helpers (such as __name) into browser-side code.
            const info = (await page.evaluate(`(async () => {
                const a = "gpu" in navigator ? await navigator.gpu.requestAdapter() : null;
                let frames = 0;
                const t = performance.now();
                await new Promise((done) => {
                    const tick = () => { frames++; if (performance.now() - t < 1000) requestAnimationFrame(tick); else done(); };
                    requestAnimationFrame(tick);
                });
                return { adapter: a ? a.info.vendor + "/" + a.info.architecture + "/" + a.info.description : "none", rafPerSecond: frames };
            })()`)) as { adapter: string; rafPerSecond: number };
            const shot = share(await page.locator("canvas").screenshot());
            const dataUrl = await page.evaluate(() => (document.querySelector("canvas") as HTMLCanvasElement).toDataURL("image/png"));
            const data = share(Buffer.from(dataUrl.split(",")[1]!, "base64"));
            console.log(`${label.padEnd(36)} adapter=${info.adapter} raf/s=${info.rafPerSecond} screenshot=${shot} toDataURL=${data}`);
            for (const w of warnings.slice(0, 4)) console.log(`    ${w}`);
            await browser.close();
        } catch (error) {
            console.log(`${label.padEnd(36)} launch/run failed: ${(error as Error).message.split("\n")[0]}`);
        }
    }
}
await server.close();
