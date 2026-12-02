import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export interface GeneratedOutput {
    /** Absolute path -> content. */
    files: Map<string, string>;
    /** Directories fully owned by the generator; files not in `files` are removed (or reported in check mode). */
    ownedDirs?: string[];
}

/** Write generated files, or with `check` report out-of-date files without writing. Returns false when out of date. */
export function writeOrCheck(output: GeneratedOutput, check: boolean): boolean {
    const stale: string[] = [];
    for (const [path, content] of output.files) {
        const current = existsSync(path) ? readFileSync(path, "utf8") : undefined;
        if (current === content) continue;
        stale.push(relative(repoRoot, path));
        if (!check) {
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, content);
        }
    }
    for (const dir of output.ownedDirs ?? []) {
        if (!existsSync(dir)) continue;
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (output.files.has(path)) continue;
            stale.push(`${relative(repoRoot, path)} (stale)`);
            if (!check) rmSync(path, { recursive: true, force: true });
        }
    }
    if (check && stale.length) {
        console.error(`Generated files are out of date. Run the generator without --check:\n${stale.map((s) => `  ${s}`).join("\n")}`);
        return false;
    }
    if (!check) console.log(stale.length ? `Updated ${stale.length} file(s).` : "Generated files already up to date.");
    return true;
}

export function relPath(path: string): string {
    return relative(repoRoot, path);
}
