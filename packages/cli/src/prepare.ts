/**
 * Build step: copy skills/ and the project names into packages/cli/bundle so the published CLI ships them.
 * Runs from the repository with tsx; it is not part of the compiled CLI.
 */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { listSkillFiles, loadProjectConfig, loadSkills, skillDescription, skillEngine, skillName } from "@babylon-skills/shared";
import { INDEX_FILE, type BundleIndex } from "./bundle.ts";

export function prepareBundle(repoRoot: string, outDir: string): BundleIndex {
    const config = loadProjectConfig(repoRoot);
    const { skills, errors } = loadSkills(join(repoRoot, "skills"));
    if (errors.length) throw new Error(errors.map((e) => `${e.skillFile}: ${e.message}`).join("\n"));

    rmSync(outDir, { recursive: true, force: true });
    const index: BundleIndex = { displayName: config.displayName, pluginName: config.pluginName, version: config.version, packages: config.packages, skills: [] };
    for (const skill of skills) {
        const name = skillName(skill);
        const files = listSkillFiles(skill);
        for (const file of files) {
            const dest = join(outDir, "skills", skill.dirName, ...file.split("/"));
            mkdirSync(dirname(dest), { recursive: true });
            copyFileSync(join(skill.dir, ...file.split("/")), dest);
        }
        index.skills.push({ name, engine: skillEngine(skill) ?? "both", description: skillDescription(skill), files });
    }
    writeFileSync(join(outDir, INDEX_FILE), `${JSON.stringify(index, null, 2)}\n`);
    return index;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const index = prepareBundle(resolve(packageDir, "..", ".."), join(packageDir, "bundle"));
    console.log(`Bundled ${index.skills.length} skill(s) into ${join(packageDir, "bundle")}.`);
}
