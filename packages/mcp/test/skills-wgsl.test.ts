/**
 * Every Lite shader call in the skills (SKILL.md and references/ code blocks, and assets/*.ts) whose WGSL
 * can be read statically must compile the way Lite builds it. Runs with Dawn when it loads, else naga.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractCodeBlocks, isTypeCheckedLang, listSkillFiles, loadSkills, resolveBlockEngine, skillEngine } from "@babylon-skills/shared";
import { bundleRoot, findPackageDir } from "../src/context.ts";
import { extractLiteShaders } from "../src/extract.ts";
import { loadLiteKit, loadWgslBackend, validateLiteShader } from "../src/wgsl.ts";

interface Unit {
    source: string;
    line: number;
    code: string;
}

function liteUnits(): Unit[] {
    const units: Unit[] = [];
    for (const skill of loadSkills(join(bundleRoot, "skills")).skills) {
        const engine = skillEngine(skill);
        if (!engine) continue;
        for (const rel of listSkillFiles(skill)) {
            const file = join(skill.dir, rel);
            if (rel === "SKILL.md" || (rel.startsWith("references/") && rel.endsWith(".md"))) {
                const markdown = rel === "SKILL.md" ? skill.body : readFileSync(file, "utf8");
                const offset = rel === "SKILL.md" ? skill.bodyStartLine - 1 : 0;
                for (const block of extractCodeBlocks(markdown)) {
                    if (!isTypeCheckedLang(block.lang) || block.flags.has("foreign") || resolveBlockEngine(block, engine) !== "lite") continue;
                    units.push({ source: `${skill.dirName}/${rel}`, line: offset + block.line, code: block.code });
                }
            } else if (rel.startsWith("assets/") && rel.endsWith(".ts") && !rel.endsWith(".d.ts")) {
                const code = readFileSync(file, "utf8");
                if (resolveBlockEngine({ attrs: {}, code }, engine) === "lite") units.push({ source: `${skill.dirName}/${rel}`, line: 1, code });
            }
        }
    }
    return units;
}

describe("WGSL in skills", () => {
    it("compiles as Lite builds it", async () => {
        const { backend, problems: loadProblems } = await loadWgslBackend("auto");
        expect(backend, loadProblems.join("\n")).toBeDefined();
        const kit = await loadLiteKit(findPackageDir(bundleRoot, "@babylonjs/lite")!);
        const failures: string[] = [];
        let checked = 0;
        for (const unit of liteUnits()) {
            for (const shader of extractLiteShaders(unit.code).shaders) {
                const where = `${unit.source}:${unit.line + shader.line - 1} ${shader.call}`;
                try {
                    const result = await validateLiteShader(backend!, kit, shader.kind, shader.input);
                    for (const p of result.problems) failures.push(`${where}: ${p.slot ?? "pipeline"}${p.line ? ` line ${p.line}:${p.column}` : ""}: ${p.message}`);
                } catch (e) {
                    failures.push(`${where}: ${e instanceof Error ? e.message : String(e)}`);
                }
                checked++;
            }
        }
        expect(failures).toEqual([]);
        expect(checked).toBeGreaterThan(0);
    }, 60_000);
});
