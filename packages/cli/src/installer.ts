import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CORE_SKILL, skillSourcePath, type Bundle, type BundledSkill } from "./bundle.ts";

/** Recorded in each skills folder so updates and uninstalls touch only what the CLI wrote. */
export interface Manifest {
    tool: string;
    version: string;
    /** Skill name -> file path (POSIX, relative to the skill folder) -> sha256 of the content the CLI wrote. */
    skills: Record<string, { files: Record<string, string> }>;
}

export type SkillStatus = "installed" | "updated" | "unchanged" | "conflict" | "removed";

export interface SkillReport {
    name: string;
    status: SkillStatus;
    written: string[];
    removed: string[];
    /** Files that differ from what the CLI wrote; left untouched. */
    conflicts: string[];
}

export interface FolderReport {
    path: string;
    skills: SkillReport[];
}

export interface RunOptions {
    force?: boolean;
    dryRun?: boolean;
}

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function manifestFileName(bundle: Pick<Bundle, "packages">): string {
    return `.${bundle.packages.cli}-manifest.json`;
}

const sha256 = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

function fileHash(path: string): string | undefined {
    if (!existsSync(path)) return undefined;
    const stat = lstatSync(path);
    // A directory or symlink where a file should be is never ours to overwrite.
    if (!stat.isFile()) return "";
    return sha256(readFileSync(path));
}

function isSafeRelative(file: string): boolean {
    return file.length > 0 && !file.startsWith("/") && !/^[a-zA-Z]:/.test(file) && file.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

export function readManifest(folder: string, bundle: Pick<Bundle, "packages">): Manifest | undefined {
    const path = join(folder, manifestFileName(bundle));
    if (!existsSync(path)) return undefined;
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<Manifest>;
    const skills: Manifest["skills"] = {};
    for (const [name, entry] of Object.entries(parsed.skills ?? {})) {
        if (!SKILL_NAME.test(name) || !entry || typeof entry.files !== "object") continue;
        const files: Record<string, string> = {};
        for (const [file, hash] of Object.entries(entry.files)) if (isSafeRelative(file) && typeof hash === "string") files[file] = hash;
        skills[name] = { files };
    }
    return { tool: String(parsed.tool ?? bundle.packages.cli), version: String(parsed.version ?? ""), skills };
}

function writeManifest(folder: string, bundle: Bundle, manifest: Manifest, dryRun: boolean): void {
    if (dryRun) return;
    const path = join(folder, manifestFileName(bundle));
    if (!Object.keys(manifest.skills).length) {
        rmSync(path, { force: true });
        // Also drop a tool folder such as `.agents/` that only existed to hold the skills.
        removeEmptyDirs(folder, dirname(folder));
        return;
    }
    mkdirSync(folder, { recursive: true });
    const sorted: Manifest = { tool: bundle.packages.cli, version: bundle.version, skills: {} };
    for (const name of Object.keys(manifest.skills).sort()) sorted.skills[name] = manifest.skills[name]!;
    writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
}

/** Remove `dir` and its parents up to and including `stop` while they are empty. */
function removeEmptyDirs(dir: string, stop: string): void {
    for (let current = dir; current.startsWith(stop); current = dirname(current)) {
        if (!existsSync(current) || readdirSync(current).length) return;
        rmdirSync(current);
        if (current === stop) return;
    }
}

/** Skills to install: those matching any pattern (all when none), plus the core rules every other skill assumes. */
export function selectSkills(bundle: Bundle, only?: readonly string[]): BundledSkill[] {
    if (!only?.length) return bundle.skills;
    const patterns = only.map((p) => ({ p, re: globToRegExp(p) }));
    const unmatched = patterns.filter(({ re }) => !bundle.skills.some((s) => re.test(s.name))).map(({ p }) => p);
    if (unmatched.length) throw new Error(`No skill matches ${unmatched.map((p) => `"${p}"`).join(", ")}. Run "list" to see the available skills.`);
    return bundle.skills.filter((s) => s.name === CORE_SKILL || patterns.some(({ re }) => re.test(s.name)));
}

export function globToRegExp(glob: string): RegExp {
    const body = glob
        .split("")
        .map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
        .join("");
    return new RegExp(`^${body}$`);
}

/** Bring one skill folder in line with the bundle, refusing to overwrite or delete files the user changed. */
function syncSkill(bundle: Bundle, folder: string, manifest: Manifest, skill: BundledSkill, options: RunOptions): SkillReport {
    const dir = join(folder, skill.name);
    const previous = manifest.skills[skill.name]?.files ?? {};
    const next: Record<string, string> = {};
    const writes: string[] = [];
    const removals: string[] = [];
    const conflicts: string[] = [];

    for (const file of skill.files) {
        const source = readFileSync(skillSourcePath(bundle, skill.name, file));
        const hash = sha256(source);
        next[file] = hash;
        const current = fileHash(join(dir, ...file.split("/")));
        if (current === hash) continue;
        if (current === undefined || current === previous[file]) writes.push(file);
        else conflicts.push(file);
    }
    for (const [file, hash] of Object.entries(previous)) {
        if (file in next) continue;
        const current = fileHash(join(dir, ...file.split("/")));
        if (current === undefined) continue;
        if (current === hash) removals.push(file);
        else conflicts.push(file);
    }

    const known = skill.name in manifest.skills;
    if (conflicts.length && !options.force) return { name: skill.name, status: "conflict", written: [], removed: [], conflicts };
    if (options.force) {
        for (const file of conflicts) (file in next ? writes : removals).push(file);
    }

    if (!options.dryRun) {
        for (const file of removals) {
            const path = join(dir, ...file.split("/"));
            rmSync(path, { recursive: true, force: true });
            removeEmptyDirs(dirname(path), dir);
        }
        for (const file of writes) {
            const dest = join(dir, ...file.split("/"));
            mkdirSync(dirname(dest), { recursive: true });
            if (existsSync(dest) && !lstatSync(dest).isFile()) rmSync(dest, { recursive: true, force: true });
            copyFileSync(skillSourcePath(bundle, skill.name, file), dest);
        }
    }
    manifest.skills[skill.name] = { files: next };
    const changed = writes.length + removals.length > 0;
    const status: SkillStatus = !known ? "installed" : changed ? "updated" : "unchanged";
    return { name: skill.name, status, written: writes, removed: removals, conflicts: options.force ? [] : conflicts };
}

function removeSkill(folder: string, manifest: Manifest, name: string, options: RunOptions): SkillReport {
    const dir = join(folder, name);
    const files = manifest.skills[name]?.files ?? {};
    const removed: string[] = [];
    const conflicts: string[] = [];
    for (const [file, hash] of Object.entries(files)) {
        const path = join(dir, ...file.split("/"));
        const current = fileHash(path);
        if (current === undefined) continue;
        if (current !== hash && !options.force) {
            conflicts.push(file);
            continue;
        }
        removed.push(file);
        if (!options.dryRun) {
            rmSync(path, { recursive: true, force: true });
            removeEmptyDirs(dirname(path), dir);
        }
    }
    if (conflicts.length) return { name, status: "conflict", written: [], removed, conflicts };
    delete manifest.skills[name];
    return { name, status: "removed", written: [], removed, conflicts };
}

export function install(bundle: Bundle, folders: readonly string[], skills: readonly BundledSkill[], options: RunOptions = {}): FolderReport[] {
    return folders.map((folder) => {
        const manifest = readManifest(folder, bundle) ?? { tool: bundle.packages.cli, version: bundle.version, skills: {} };
        const reports = skills.map((skill) => syncSkill(bundle, folder, manifest, skill, options));
        writeManifest(folder, bundle, manifest, !!options.dryRun);
        return { path: folder, skills: reports };
    });
}

/** Re-install every skill a folder's manifest lists; skills no longer shipped are removed. */
export function update(bundle: Bundle, folders: readonly string[], only: readonly string[] | undefined, options: RunOptions = {}): FolderReport[] {
    const filter = only?.length ? only.map(globToRegExp) : undefined;
    const reports: FolderReport[] = [];
    for (const folder of folders) {
        const manifest = readManifest(folder, bundle);
        if (!manifest) continue;
        const names = Object.keys(manifest.skills).filter((n) => !filter || filter.some((re) => re.test(n)));
        const skillReports = names.map((name) => {
            const skill = bundle.skills.find((s) => s.name === name);
            return skill ? syncSkill(bundle, folder, manifest, skill, options) : removeSkill(folder, manifest, name, options);
        });
        writeManifest(folder, bundle, manifest, !!options.dryRun);
        reports.push({ path: folder, skills: skillReports });
    }
    return reports;
}

/** Remove only files the manifest records, and only when they still match what was installed. */
export function uninstall(bundle: Bundle, folders: readonly string[], only: readonly string[] | undefined, options: RunOptions = {}): FolderReport[] {
    const filter = only?.length ? only.map(globToRegExp) : undefined;
    const reports: FolderReport[] = [];
    for (const folder of folders) {
        const manifest = readManifest(folder, bundle);
        if (!manifest) continue;
        const names = Object.keys(manifest.skills).filter((n) => !filter || filter.some((re) => re.test(n)));
        const skillReports = names.map((name) => removeSkill(folder, manifest, name, options));
        writeManifest(folder, bundle, manifest, !!options.dryRun);
        reports.push({ path: folder, skills: skillReports });
    }
    return reports;
}
