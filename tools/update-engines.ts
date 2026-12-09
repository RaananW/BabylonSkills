/**
 * Update the pinned engines and re-verify skills.
 *
 *   pnpm update:engines [--lite <version|latest>] [--core <version|latest>] [--min-age-days <n>]
 *
 * 1. Resolves target versions (newest stable release at least --min-age-days old, default 1).
 * 2. Diffs the Lite public API before and after, and reads the Lite changelog in between.
 * 3. Installs the new exact versions and type-checks every skill against them.
 * 4. Per skill whose verified range no longer covers the pins:
 *    - auto-verified: code compiles, no used Lite symbol was removed/changed or named in the changelog,
 *      and no breaking change hit a module it uses -> range widened, last-verified bumped;
 *    - needs-review: range still widened so the PR is complete, but listed with reasons for a human or agent.
 * 5. Regenerates references/adapters and writes .cache/engine-update-report.md (the PR body).
 * Writes `changed`, `needs_review` and `title` to $GITHUB_OUTPUT when set.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import semver from "semver";
import {
    buildApiIndex,
    changelogEntries,
    classifySkillUpdate,
    collectCheckUnits,
    diffApiIndexes,
    evaluateProbes,
    listSkillFiles,
    loadProjectConfig,
    loadSkills,
    readInstalledVersion,
    referencedSymbols,
    setFrontmatterMetadata,
    skillMetadata,
    typecheckUnits,
    type ApiIndex,
    type FeatureProbe,
    type SkillUpdateResult,
} from "@babylon-skills/shared";
import { relPath, repoRoot } from "./lib/output.ts";

const { values } = parseArgs({
    options: {
        lite: { type: "string", default: "latest" },
        core: { type: "string", default: "latest" },
        "min-age-days": { type: "string", default: "1" },
    },
});
const minAgeMs = Number(values["min-age-days"]) * 86_400_000;
const ENGINES = [
    { pkg: "@babylonjs/lite", key: "babylon-lite", requested: values.lite! },
    { pkg: "@babylonjs/core", key: "babylonjs", requested: values.core! },
] as const;

const liteDir = join(repoRoot, "node_modules", "@babylonjs", "lite");
const reportPath = join(repoRoot, ".cache", "engine-update-report.md");
const today = new Date().toISOString().slice(0, 10);

const current: Record<string, string> = {};
const target: Record<string, string> = {};
for (const engine of ENGINES) {
    current[engine.key] = readInstalledVersion(repoRoot, engine.pkg) ?? "0.0.0";
    target[engine.key] = engine.requested === "latest" ? await resolveLatest(engine.pkg) : engine.requested;
    console.log(`${engine.pkg}: ${current[engine.key]} -> ${target[engine.key]}`);
}
const bumped = ENGINES.filter((e) => current[e.key] !== target[e.key]);
if (bumped.length === 0) {
    console.log("Engines are up to date.");
    output({ changed: "false", needs_review: "false", title: "" });
    process.exit(0);
}

const oldLite = buildApiIndex(liteDir);
// Babylon.js add-on packages release in lockstep with @babylonjs/core and must stay on the same version.
const COMPANIONS: Record<string, string[]> = { babylonjs: ["@babylonjs/gui", "@babylonjs/loaders", "@babylonjs/materials", "@babylonjs/inspector", "@babylonjs/serializers"] };
const specs = bumped.flatMap((e) => [e.pkg, ...(COMPANIONS[e.key] ?? []).filter((p) => readInstalledVersion(repoRoot, p))].map((p) => `${p}@${target[e.key]}`));
execFileSync("pnpm", ["add", "-Dw", "--save-exact", ...specs], { cwd: repoRoot, stdio: "inherit" });
// The MCP server ships the pinned Lite as its fallback when a project has none.
const liteSpec = specs.find((s) => s.startsWith("@babylonjs/lite@"));
const mcpPkgName = loadProjectConfig(repoRoot).packages.mcp;
if (liteSpec) execFileSync("pnpm", ["--filter", mcpPkgName, "add", "--save-exact", liteSpec], { cwd: repoRoot, stdio: "inherit" });
const newLite = buildApiIndex(liteDir);
const liteDiff = diffApiIndexes(oldLite, newLite);
const liteChangelog = changelogEntries(readFileSync(join(liteDir, "CHANGELOG.md"), "utf8"), oldLite.version, newLite.version);
const liteNames = new Set([...oldLite.entries, ...newLite.entries].map((e) => e.name));
const liteCategories = new Map(newLite.entries.map((e) => [e.name, e.category] as const));

const { skills } = loadSkills(join(repoRoot, "skills"));
const units = collectCheckUnits(skills);
const diagnostics = typecheckUnits(units, join(repoRoot, ".cache", "snippets"));

const results: SkillUpdateResult[] = [];
for (const skill of skills) {
    const metadata = skillMetadata(skill);
    const ranges = Object.fromEntries(ENGINES.map((e) => [e.key, metadata[e.key]]).filter((pair): pair is [string, string] => typeof pair[1] === "string"));
    const handWritten = [skill.raw, ...listSkillFiles(skill).filter((f) => f.startsWith("assets/")).map((f) => readFileSync(join(skill.dir, f), "utf8"))].join("\n");
    const result = classifySkillUpdate({
        name: skill.dirName,
        ranges,
        newVersions: target,
        diagnostics: diagnostics.filter((d) => d.source.startsWith(`${skill.dir}/`)).map((d) => `${relPath(d.source)}:${d.line} ${d.message.split("\n")[0]}`),
        liteSymbols: referencedSymbols(handWritten, liteNames),
        liteDiff,
        liteChangelog,
        liteCategories,
        rangePolicy: metadata["range-policy"] === "pinned" ? "pinned" : undefined,
    });
    results.push(result);
    if (result.status === "in-range") continue;
    let raw = skill.raw;
    for (const [key, range] of Object.entries(result.newRanges)) if (range !== ranges[key]) raw = setFrontmatterMetadata(raw, key, range);
    if (result.status === "auto-verified") raw = setFrontmatterMetadata(raw, "last-verified", today);
    writeFileSync(skill.skillFile, raw);
}

for (const script of ["gen:api-index", "build:adapters"]) execFileSync("pnpm", ["-s", script], { cwd: repoRoot, stdio: "inherit" });

const review = results.filter((r) => r.status === "needs-review");
const title = bumped.map((e) => `${e.pkg} ${target[e.key]}`).join(", ");
mkdirSync(join(repoRoot, ".cache"), { recursive: true });
writeFileSync(reportPath, renderReport());
console.log(`Report: ${relPath(reportPath)}. ${review.length} skill(s) need review.`);
output({ changed: "true", needs_review: String(review.length > 0), title });

async function resolveLatest(pkg: string): Promise<string> {
    const response = await fetch(`https://registry.npmjs.org/${pkg.replace("/", "%2F")}`);
    if (!response.ok) throw new Error(`npm registry returned ${response.status} for ${pkg}`);
    const meta = (await response.json()) as { "dist-tags": Record<string, string>; time: Record<string, string> };
    const cutoff = Date.now() - minAgeMs;
    const latest = meta["dist-tags"].latest!;
    const eligible = Object.entries(meta.time)
        .filter(([v, time]) => semver.valid(v) && !semver.prerelease(v) && semver.lte(v, latest) && Date.parse(time) <= cutoff)
        .map(([v]) => v)
        .sort(semver.rcompare);
    const installed = readInstalledVersion(repoRoot, pkg) ?? "0.0.0";
    const best = eligible[0];
    return best && semver.gt(best, installed) ? best : installed;
}

function output(values: Record<string, string>): void {
    if (!process.env.GITHUB_OUTPUT) return;
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(""));
}

function renderReport(): string {
    let md = `## Engine update\n\n| Package | From | To |\n|---|---|---|\n`;
    for (const e of ENGINES) md += `| \`${e.pkg}\` | ${current[e.key]} | ${target[e.key]} |\n`;

    md += `\n## Skills\n\n| Skill | Result |\n|---|---|\n`;
    const label = { "in-range": "Already covered", "auto-verified": "Re-verified automatically", "needs-review": "**Needs review**" } as const;
    for (const r of results) md += `| \`${r.name}\` | ${label[r.status]} |\n`;

    if (review.length) {
        md += `\n### Needs review\n\nThe version ranges below were widened so this PR is complete, but these skills must be re-verified before merging.\n`;
        for (const r of review) md += `\n**\`${r.name}\`**\n\n${r.reasons.map((reason) => `- ${reason}`).join("\n")}\n`;
        md += `\n<details><summary>Prompt for an agent</summary>\n\n\`\`\`text\nRe-verify these skills against ${title}: ${review.map((r) => r.name).join(", ")}.\nFollow "Re-verifying a skill" in CONTRIBUTING.md. The reasons for each skill are in this PR description.\nCheck every API and behavior the skill describes against node_modules/@babylonjs/lite/index.d.ts and the linked changelog PRs, fix the skill, set metadata.last-verified to today, and make \`pnpm check\` pass.\n\`\`\`\n\n</details>\n`;
    }

    if (bumped.some((e) => e.key === "babylon-lite")) {
        md += `\n## Babylon Lite API changes (${oldLite.version} → ${newLite.version})\n\n`;
        md += `${liteDiff.added.length} added, ${liteDiff.removed.length} removed, ${liteDiff.changed.length} changed signatures.\n`;
        md += section("Removed", liteDiff.removed.map((e) => `\`${e.name}\``));
        md += section("Changed", liteDiff.changed.map((c) => `\`${c.name}\`: \`${c.before.join(" / ")}\` → \`${c.after.join(" / ")}\``));
        md += section("Added", liteDiff.added.map((e) => `\`${e.name}\` (${e.category})`));
        md += featureChanges(oldLite, newLite);
        const breaking = liteChangelog.filter((e) => e.breaking);
        md += section("Breaking changes in the changelog", breaking.map((e) => `${e.version}${e.scope ? ` **${e.scope}**` : ""}: ${e.text}`));
    }
    return md;
}

function section(title: string, items: string[], limit = 60): string {
    if (!items.length) return "";
    const shown = items.slice(0, limit).map((i) => `- ${i}`).join("\n");
    const more = items.length > limit ? `\n- … and ${items.length - limit} more` : "";
    return `\n### ${title}\n\n${shown}${more}\n`;
}

function featureChanges(before: ApiIndex, after: ApiIndex): string {
    const { probes } = JSON.parse(readFileSync(join(repoRoot, "config", "feature-probes.json"), "utf8")) as { probes: FeatureProbe[] };
    const was = new Map(evaluateProbes(before, probes).map((r) => [r.probe.feature, r.status]));
    const changes = evaluateProbes(after, probes)
        .filter((r) => r.status !== was.get(r.probe.feature))
        .map((r) => `${r.probe.feature}: ${was.get(r.probe.feature)} → ${r.status}`);
    return section("Feature status changes (consider new or updated skills)", changes);
}
