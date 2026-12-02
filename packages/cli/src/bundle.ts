import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CORE_SKILL = "babylon-core-rules";
export const INDEX_FILE = "index.json";

export type BundledEngine = "lite" | "babylonjs" | "both";

export interface BundledSkill {
    name: string;
    engine: BundledEngine;
    description: string;
    /** POSIX paths relative to the skill folder. */
    files: string[];
}

/** `index.json` written by `prepare.ts` next to the copied `skills/` folder. */
export interface BundleIndex {
    displayName: string;
    /** Plugin name; also the MCP server key in generated configs. */
    pluginName: string;
    version: string;
    packages: { cli: string; mcp: string };
    skills: BundledSkill[];
}

export interface Bundle extends BundleIndex {
    skillsDir: string;
}

/** `bundle/` beside `dist/` (published package) or beside `src/` (repository checkout after `pnpm build`). */
export function defaultBundleDir(): string {
    return resolve(dirname(fileURLToPath(import.meta.url)), "..", "bundle");
}

export function loadBundle(dir = defaultBundleDir()): Bundle {
    const indexPath = join(dir, INDEX_FILE);
    if (!existsSync(indexPath)) throw new Error(`No skills bundle at ${dir}. Run the package build first.`);
    const index = JSON.parse(readFileSync(indexPath, "utf8")) as BundleIndex;
    return { ...index, skillsDir: join(dir, "skills") };
}

export function skillSourcePath(bundle: Bundle, skill: string, file: string): string {
    return join(bundle.skillsDir, skill, ...file.split("/"));
}
