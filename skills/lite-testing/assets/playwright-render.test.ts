import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright";
import { PNG } from "pngjs";

const appUrl = process.env.APP_URL ?? "http://127.0.0.1:4173";
const ci = process.env.CI === "true";
const launchArgs = [
    "--force-color-profile=srgb",
    "--enable-unsafe-webgpu",
    ...(ci
        ? [
              "--enable-features=Vulkan",
              "--use-vulkan=swiftshader",
              "--use-webgpu-adapter=swiftshader",
              "--disable-vulkan-surface",
              "--use-angle=swiftshader",
              "--disable-vulkan-fallback-to-gl-for-testing",
              "--ignore-gpu-blocklist",
          ]
        : []),
];

interface VisualCase {
    name: string;
    path: string;
    golden: string;
    maxMad: number;
}

const cases: VisualCase[] = [
    {
        name: "default scene",
        path: "/",
        golden: resolve("test", "goldens", "default-scene.png"),
        maxMad: 1,
    },
];

function rgbMad(actualPng: Buffer, expectedPng: Buffer): number {
    const actual = PNG.sync.read(actualPng);
    const expected = PNG.sync.read(expectedPng);
    assert.equal(actual.width, expected.width, "screenshot width");
    assert.equal(actual.height, expected.height, "screenshot height");

    let sum = 0;
    for (let i = 0; i < actual.data.length; i += 4) {
        sum += Math.abs(actual.data[i]! - expected.data[i]!);
        sum += Math.abs(actual.data[i + 1]! - expected.data[i + 1]!);
        sum += Math.abs(actual.data[i + 2]! - expected.data[i + 2]!);
    }
    return sum / (actual.width * actual.height * 3);
}

function collectBrowserErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    return errors;
}

async function main(): Promise<void> {
    // One browser, context and page serve every case in this process.
    const browser = await chromium.launch({ headless: true, args: launchArgs });
    try {
        const context = await browser.newContext({
            viewport: { width: 800, height: 600 },
            deviceScaleFactor: 1,
        });
        const page = await context.newPage();
        const browserErrors = collectBrowserErrors(page);

        for (const testCase of cases) {
            browserErrors.length = 0;
            await page.goto(new URL(testCase.path, appUrl).href, { waitUntil: "domcontentloaded" });
            await page.locator("canvas[data-test-ready='true']").waitFor({
                state: "visible",
                timeout: 60_000,
            });

            const actual = await page.locator("canvas").screenshot({
                animations: "disabled",
                scale: "css",
            });
            const engineErrors = await page.evaluate(() => window.__liteTest?.errors ?? []);
            assert.deepEqual(engineErrors, [], `${testCase.name}: Lite GPU/device errors`);
            assert.deepEqual(browserErrors, [], `${testCase.name}: browser errors`);

            const expected = await readFile(testCase.golden);
            const mad = rgbMad(actual, expected);
            assert.ok(
                mad <= testCase.maxMad,
                `${testCase.name}: RGB MAD ${mad.toFixed(3)} exceeds ${testCase.maxMad}`,
            );
        }
    } finally {
        await browser.close();
    }
}

declare global {
    interface Window {
        __liteTest?: {
            capture: () => Promise<{ width: number; height: number; data: number[] }>;
            errors: string[];
        };
    }
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
