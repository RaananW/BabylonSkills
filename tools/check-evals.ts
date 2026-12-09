/**
 * Validate evals/: one file per skill, at least 3 cases, and every expected symbol must be a real export of the
 * case's engine (`@babylonjs/lite`, or one of the Babylon.js packages below for `engine: babylonjs`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiIndex, collectPackageExportNames, expectedSymbols, exportedDeclarationNames, loadSkills, parseEvalFile } from "@babylon-skills/shared";
import { repoRoot } from "./lib/output.ts";

const MIN_CASES = 3;
const evalsDir = join(repoRoot, "evals");
const { skills } = loadSkills(join(repoRoot, "skills"));
const entryExports = (relFile: string): string[] => {
    const file = join(repoRoot, "node_modules", relFile);
    return existsSync(file) ? exportedDeclarationNames(readFileSync(file, "utf8"), file) : [];
};
// Lite cases may also use Inspector Lite (`@babylonjs/inspector/lite`) and Underglass (`@underglass/*`), which builds on `@babylonjs/lite`.
const liteExports = new Set([
    ...buildApiIndex(join(repoRoot, "node_modules", "@babylonjs", "lite")).entries.map((e) => e.name),
    ...collectPackageExportNames(join(repoRoot, "node_modules", "@babylonjs", "inspector", "lib", "lite")),
    ...entryExports(join("@underglass", "core", "dist", "library", "index.d.ts")),
    ...entryExports(join("@underglass", "react", "dist", "library", "index.d.ts")),
    ...entryExports(join("@underglass", "html-in-canvas-polyfill", "dist", "types", "index.d.ts")),
]);
const BABYLONJS_PACKAGES = ["core", "gui", "loaders", "materials", "inspector", "serializers"];
let babylonjsExports: Set<string> | undefined;
/** Scanning every Babylon.js declaration file takes a moment, so do it only when a case needs it. */
const getBabylonjsExports = (): Set<string> =>
    (babylonjsExports ??= new Set(BABYLONJS_PACKAGES.flatMap((pkg) => [...collectPackageExportNames(join(repoRoot, "node_modules", "@babylonjs", pkg))])));
const problems: string[] = [];
let caseCount = 0;

for (const skill of skills) {
    const file = join(evalsDir, `${skill.dirName}.yaml`);
    if (!existsSync(file)) {
        problems.push(`evals/${skill.dirName}.yaml is missing (every skill needs at least ${MIN_CASES} eval cases)`);
        continue;
    }
    try {
        const evals = parseEvalFile(readFileSync(file, "utf8"), `evals/${skill.dirName}.yaml`);
        if (evals.skill !== skill.dirName) problems.push(`evals/${skill.dirName}.yaml: skill must be "${skill.dirName}"`);
        if (evals.cases.length < MIN_CASES) problems.push(`evals/${skill.dirName}.yaml: has ${evals.cases.length} case(s), needs ${MIN_CASES}`);
        caseCount += evals.cases.length;
        for (const c of evals.cases) {
            const lite = c.expect.engine === "lite";
            const exports = lite ? liteExports : getBabylonjsExports();
            const unknown = expectedSymbols(c.expect).filter((s) => !exports.has(s));
            const source = lite ? "@babylonjs/lite (or @babylonjs/inspector/lite, @underglass/*)" : `@babylonjs/{${BABYLONJS_PACKAGES.join(",")}}`;
            if (unknown.length) problems.push(`evals/${skill.dirName}.yaml ${c.id}: not ${source} exports: ${unknown.join(", ")}`);
        }
    } catch (error) {
        problems.push((error as Error).message);
    }
}
const known = new Set(skills.map((s) => `${s.dirName}.yaml`));
for (const name of readdirSync(evalsDir)) if (name.endsWith(".yaml") && !known.has(name)) problems.push(`evals/${name} has no matching skill`);

for (const p of problems) console.error(p);
console.log(`Checked ${caseCount} eval case(s) for ${skills.length} skill(s): ${problems.length} problem(s).`);
if (problems.length) process.exit(1);
