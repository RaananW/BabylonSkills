import semver from "semver";
import type { ApiEntry, ApiIndex } from "./api-index.ts";

export interface ApiDiff {
    added: ApiEntry[];
    removed: ApiEntry[];
    changed: { name: string; before: string[]; after: string[] }[];
}

export function diffApiIndexes(before: ApiIndex, after: ApiIndex): ApiDiff {
    const oldByName = new Map(before.entries.map((e) => [e.name, e]));
    const newByName = new Map(after.entries.map((e) => [e.name, e]));
    const added = after.entries.filter((e) => !oldByName.has(e.name));
    const removed = before.entries.filter((e) => !newByName.has(e.name));
    const changed: ApiDiff["changed"] = [];
    for (const entry of after.entries) {
        const old = oldByName.get(entry.name);
        if (old && old.signatures.join("\n") !== entry.signatures.join("\n")) {
            changed.push({ name: entry.name, before: old.signatures, after: entry.signatures });
        }
    }
    return { added, removed, changed };
}

/** Identifiers in `text` that are names in `known`. */
export function referencedSymbols(text: string, known: ReadonlySet<string>): Set<string> {
    const found = new Set<string>();
    for (const match of text.matchAll(/[A-Za-z_$][\w$]*/g)) if (known.has(match[0])) found.add(match[0]);
    return found;
}

export interface ChangelogEntry {
    version: string;
    section: string;
    scope?: string;
    text: string;
    breaking: boolean;
}

/** Bullet entries from a release-please style CHANGELOG for versions in (from, to]. */
export function changelogEntries(changelog: string, from: string, to: string): ChangelogEntry[] {
    const entries: ChangelogEntry[] = [];
    let version: string | undefined;
    let section = "";
    for (const line of changelog.split("\n")) {
        const heading = /^## .*?v?(\d+\.\d+\.\d+(?:-[\w.]+)?)\s*$/.exec(line);
        if (heading) {
            const v = heading[1]!;
            version = semver.gt(v, from) && semver.lte(v, to) ? v : undefined;
            section = "";
            continue;
        }
        if (!version) continue;
        const sub = /^### (.*)$/.exec(line);
        if (sub) {
            section = sub[1]!.replace(/^[^\p{L}]+/u, "").trim();
            continue;
        }
        const bullet = /^- (?:\*\*([^*:]+):\*\*\s*)?(.*)$/.exec(line);
        if (bullet) {
            entries.push({ version, section, scope: bullet[1]?.trim(), text: bullet[2]!.trim(), breaking: /breaking/i.test(section) });
        }
    }
    return entries;
}

/**
 * Widen a verified range so it also covers `version`, keeping the lower bound and the granularity of the
 * upper bound: `>=1.43.0 <1.44.0` + 1.45.2 -> `>=1.43.0 <1.46.0`; `>=9.0.0 <10.0.0` + 10.1.0 -> `>=9.0.0 <11.0.0`.
 */
export function widenRange(range: string, version: string): string {
    if (semver.satisfies(version, range)) return range;
    const lower = semver.minVersion(range)?.version ?? version;
    const upper = upperBound(range);
    const majorGranular = upper !== undefined && upper.minor === 0 && upper.patch === 0;
    const next = semver.inc(version, majorGranular ? "major" : "minor")!;
    return `>=${lower} <${next}`;
}

/** Range that covers exactly the minor line of `version`, for skills whose content is generated per version. */
export function pinnedRange(version: string): string {
    return `>=${version} <${semver.inc(version, "minor")}`;
}

function upperBound(range: string): semver.SemVer | undefined {
    for (const set of new semver.Range(range).set) {
        for (const comparator of set) if (comparator.operator === "<") return comparator.semver;
    }
    return undefined;
}

export type SkillUpdateStatus = "in-range" | "auto-verified" | "needs-review";

export interface SkillUpdateInput {
    name: string;
    /** Engine package key in skill metadata (`babylon-lite` or `babylonjs`) -> current range. */
    ranges: Record<string, string>;
    /** Engine package key -> new pinned version. */
    newVersions: Record<string, string>;
    /** Type-check errors in this skill's code against the new versions. */
    diagnostics: string[];
    /** Lite symbols referenced in hand-written content (SKILL.md and assets). */
    liteSymbols: ReadonlySet<string>;
    liteDiff?: ApiDiff;
    /** Lite changelog entries between the old and new pinned versions. */
    liteChangelog: readonly ChangelogEntry[];
    /** Category of each Lite export, to match breaking-change scopes. */
    liteCategories: ReadonlyMap<string, string>;
    /** `pinned` skills are regenerated per version, so their range moves instead of widening. */
    rangePolicy?: "pinned";
}

export interface SkillUpdateResult {
    name: string;
    status: SkillUpdateStatus;
    reasons: string[];
    newRanges: Record<string, string>;
}

export function classifySkillUpdate(input: SkillUpdateInput): SkillUpdateResult {
    const outOfRange = Object.entries(input.ranges).filter(([key, range]) => {
        const version = input.newVersions[key];
        return version !== undefined && !semver.satisfies(version, range);
    });

    // Hard evidence applies even inside the verified range: broad ranges must not hide removed APIs.
    const reasons = [...input.diagnostics.map((d) => `Type error: ${d}`)];
    if (input.rangePolicy !== "pinned") {
        for (const entry of input.liteDiff?.removed ?? []) if (input.liteSymbols.has(entry.name)) reasons.push(`Uses \`${entry.name}\`, which was removed.`);
        for (const change of input.liteDiff?.changed ?? []) if (input.liteSymbols.has(change.name)) reasons.push(`Uses \`${change.name}\`, whose signature changed.`);
    }
    if (outOfRange.length === 0) {
        return { name: input.name, status: reasons.length ? "needs-review" : "in-range", reasons, newRanges: { ...input.ranges } };
    }

    // Softer signals only matter when the skill was never verified against the new version.
    const liteChanged = outOfRange.some(([key]) => key === "babylon-lite");
    if (liteChanged && input.rangePolicy !== "pinned") {
        const functions = [...input.liteSymbols].filter((s) => /^[a-z]/.test(s));
        const usedCategories = new Set(functions.map((s) => input.liteCategories.get(s)).filter((c): c is string => !!c));
        for (const entry of input.liteChangelog) {
            const mentioned = functions.filter((s) => new RegExp(`\\b${s.replace(/\$/g, "\\$")}\\b`).test(entry.text));
            if (mentioned.length) reasons.push(`Changelog ${entry.version} mentions ${mentioned.map((s) => `\`${s}\``).join(", ")}: ${entry.text}`);
            else if (entry.breaking && entry.scope && usedCategories.has(entry.scope)) {
                reasons.push(`Breaking change ${entry.version} in \`${entry.scope}\`, which this skill uses: ${entry.text}`);
            }
        }
    }

    const newRanges = { ...input.ranges };
    for (const [key, range] of outOfRange) {
        const version = input.newVersions[key]!;
        newRanges[key] = input.rangePolicy === "pinned" ? pinnedRange(version) : widenRange(range, version);
    }
    return { name: input.name, status: reasons.length ? "needs-review" : "auto-verified", reasons, newRanges };
}

/** Replace a `metadata` value in SKILL.md frontmatter, keeping the rest of the file byte-for-byte. */
export function setFrontmatterMetadata(raw: string, key: string, value: string): string {
    const end = raw.indexOf("\n---", 3);
    if (!raw.startsWith("---\n") || end === -1) throw new Error("SKILL.md has no frontmatter");
    const head = raw.slice(0, end);
    const pattern = new RegExp(`^(\\s+${key.replace(/[-]/g, "\\-")}:\\s*).*$`, "m");
    if (!pattern.test(head)) throw new Error(`Frontmatter has no metadata.${key}`);
    return head.replace(pattern, `$1"${value}"`) + raw.slice(end);
}
