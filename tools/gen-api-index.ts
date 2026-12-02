/** Generate the Lite API reference and the feature-status table from the pinned @babylonjs/lite. Pass --check to verify only. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiIndex, evaluateProbes, renderApiIndexMarkdown, renderFeatureStatusMarkdown, type FeatureProbe } from "@babylon-skills/shared";
import { repoRoot, writeOrCheck } from "./lib/output.ts";

const check = process.argv.includes("--check");
const index = buildApiIndex(join(repoRoot, "node_modules", "@babylonjs", "lite"));

const referenceDir = join(repoRoot, "skills", "lite-api-reference", "references");
const files = new Map<string, string>();
for (const [name, content] of renderApiIndexMarkdown(index)) files.set(join(referenceDir, name), content);

const { probes } = JSON.parse(readFileSync(join(repoRoot, "config", "feature-probes.json"), "utf8")) as { probes: FeatureProbe[] };
const results = evaluateProbes(index, probes);
files.set(join(repoRoot, "skills", "choose-babylon-engine", "references", "lite-feature-status.md"), renderFeatureStatusMarkdown(index, results));

console.log(`${index.packageName}@${index.version}: ${index.entries.length} exports; ${results.filter((r) => r.status === "available").length}/${results.length} probed features available.`);
if (!writeOrCheck({ files, ownedDirs: [referenceDir] }, check)) process.exit(1);
