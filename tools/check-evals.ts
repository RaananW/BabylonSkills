/** Validate evals/: one file per skill, at least 3 cases, and every expected Lite symbol must be a real export. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiIndex, expectedSymbols, loadSkills, parseEvalFile } from "@babylon-skills/shared";
import { repoRoot } from "./lib/output.ts";

const MIN_CASES = 3;
const evalsDir = join(repoRoot, "evals");
const { skills } = loadSkills(join(repoRoot, "skills"));
const liteExports = new Set(buildApiIndex(join(repoRoot, "node_modules", "@babylonjs", "lite")).entries.map((e) => e.name));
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
            if (c.expect.engine !== "lite") continue;
            const unknown = expectedSymbols(c.expect).filter((s) => !liteExports.has(s));
            if (unknown.length) problems.push(`evals/${skill.dirName}.yaml ${c.id}: not @babylonjs/lite exports: ${unknown.join(", ")}`);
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
