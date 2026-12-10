/**
 * Build the publishable server: bundle src/ (and @babylon-skills/shared) to dist/ as plain ES modules,
 * and copy the skills and config the server reads at runtime into dist/.
 * Runtime dependencies listed in package.json stay external.
 */
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const packageDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(packageDir, "..", "..");
const outDir = join(packageDir, "dist");
const pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> };
const external = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.optionalDependencies ?? {})];
// @babylon-skills/shared is bundled, but its own dependencies (some CommonJS) must be installed alongside.
const shared = JSON.parse(readFileSync(join(repoRoot, "packages", "shared", "package.json"), "utf8")) as { dependencies?: Record<string, string> };
const unlisted = Object.keys(shared.dependencies ?? {}).filter((name) => !external.includes(name));
if (unlisted.length) throw new Error(`Add the dependencies of @babylon-skills/shared to packages/mcp/package.json: ${unlisted.join(", ")}`);

rmSync(outDir, { recursive: true, force: true });
await build({
    entryPoints: { main: join(packageDir, "src", "main.ts"), server: join(packageDir, "src", "server.ts") },
    outdir: outDir,
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: "node20",
    external: [...external, ...external.map((name) => `${name}/*`), ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
    chunkNames: "chunks/[name]-[hash]",
    logLevel: "warning",
});

// The source entry runs through tsx; the built one runs with plain node.
const mainJs = join(outDir, "main.js");
writeFileSync(mainJs, `#!/usr/bin/env node\n${readFileSync(mainJs, "utf8").replace(/^#!.*\n/, "")}`);
chmodSync(mainJs, 0o755);

cpSync(join(repoRoot, "skills"), join(outDir, "skills"), {
    recursive: true,
    filter: (src) => {
        const name = src.split(/[\\/]/).pop() ?? "";
        return name !== "node_modules" && !name.startsWith(".");
    },
});
mkdirSync(join(outDir, "config"), { recursive: true });
for (const file of ["feature-probes.json", "project.json"]) cpSync(join(repoRoot, "config", file), join(outDir, "config", file));
console.log(`Built ${outDir}`);
