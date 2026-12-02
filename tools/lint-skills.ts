/** Lint every skill: Agent Skills spec, repo conventions, size budgets, links and forbidden APIs. */
import { join } from "node:path";
import { lintSkill, loadSkills, readInstalledVersion, type Issue } from "@babylon-skills/shared";
import { relPath, repoRoot } from "./lib/output.ts";

const { skills, errors } = loadSkills(join(repoRoot, "skills"));
const installedVersions = {
    lite: readInstalledVersion(repoRoot, "@babylonjs/lite"),
    babylonjs: readInstalledVersion(repoRoot, "@babylonjs/core"),
};

const issues: Issue[] = errors.map((e) => ({ severity: "error", rule: "skill-parse", file: e.skillFile, line: e.line, message: e.message }));
for (const skill of skills) issues.push(...lintSkill(skill, { installedVersions }));

for (const issue of issues) {
    const where = `${relPath(issue.file)}${issue.line ? `:${issue.line}` : ""}`;
    console[issue.severity === "error" ? "error" : "warn"](`${where}  ${issue.severity}  ${issue.rule}  ${issue.message}`);
}
const errorCount = issues.filter((i) => i.severity === "error").length;
console.log(`Linted ${skills.length} skill(s): ${errorCount} error(s), ${issues.length - errorCount} warning(s).`);
if (errorCount) process.exit(1);
