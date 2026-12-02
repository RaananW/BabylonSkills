/** Type-check every TypeScript code block and asset in skills/ against the pinned engine packages. */
import { join } from "node:path";
import { collectCheckUnits, loadSkills, typecheckUnits } from "@babylon-skills/shared";
import { relPath, repoRoot } from "./lib/output.ts";

const { skills } = loadSkills(join(repoRoot, "skills"));
const units = collectCheckUnits(skills);
const diagnostics = typecheckUnits(units, join(repoRoot, ".cache", "snippets"));

for (const d of diagnostics) console.error(`${relPath(d.source)}:${d.line}:${d.column}  ${d.message}`);
const byEngine = (engine: string): number => units.filter((u) => u.engine === engine).length;
console.log(`Type-checked ${units.length} unit(s) (${byEngine("lite")} Lite, ${byEngine("babylonjs")} Babylon.js): ${diagnostics.length} error(s).`);
if (diagnostics.length) process.exit(1);
