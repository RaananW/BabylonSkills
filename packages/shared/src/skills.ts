import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parseSkillFile, SkillParseError } from "./markdown.ts";

export type SkillEngine = "lite" | "babylonjs" | "both";
export type CodeEngine = Exclude<SkillEngine, "both">;

export interface Skill {
    /** Directory name; must equal `frontmatter.name`. */
    dirName: string;
    dir: string;
    skillFile: string;
    raw: string;
    frontmatter: Record<string, unknown>;
    body: string;
    bodyStartLine: number;
}

export interface SkillLoadError {
    dir: string;
    skillFile: string;
    message: string;
    line?: number;
}

export interface LoadedSkills {
    skills: Skill[];
    errors: SkillLoadError[];
}

/** Load every `<root>/<name>/SKILL.md`, sorted by directory name. */
export function loadSkills(root: string): LoadedSkills {
    const skills: Skill[] = [];
    const errors: SkillLoadError[] = [];
    if (!existsSync(root)) return { skills, errors };
    for (const dirName of readdirSync(root).sort()) {
        const dir = join(root, dirName);
        if (!statSync(dir).isDirectory()) continue;
        const skillFile = join(dir, "SKILL.md");
        if (!existsSync(skillFile)) {
            errors.push({ dir, skillFile, message: "Skill directory has no SKILL.md" });
            continue;
        }
        const raw = readFileSync(skillFile, "utf8");
        try {
            const parsed = parseSkillFile(raw);
            skills.push({ dirName, dir, skillFile, raw, ...parsed });
        } catch (error) {
            if (!(error instanceof SkillParseError)) throw error;
            errors.push({ dir, skillFile, message: error.message, line: error.line });
        }
    }
    return { skills, errors };
}

/** All files in a skill directory, as POSIX paths relative to the skill root. */
export function listSkillFiles(skill: Skill): string[] {
    const out: string[] = [];
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name);
            // Tool caches (.cache, node_modules) can appear next to assets; they're never skill content.
            if (entry.isDirectory()) {
                if (!entry.name.startsWith(".") && entry.name !== "node_modules") walk(full);
            } else out.push(relative(skill.dir, full).split(sep).join("/"));
        }
    };
    walk(skill.dir);
    return out.sort();
}

export function skillName(skill: Skill): string {
    return typeof skill.frontmatter.name === "string" ? skill.frontmatter.name : skill.dirName;
}

export function skillDescription(skill: Skill): string {
    return typeof skill.frontmatter.description === "string" ? skill.frontmatter.description : "";
}

export function skillMetadata(skill: Skill): Record<string, unknown> {
    const metadata = skill.frontmatter.metadata;
    return metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as Record<string, unknown>) : {};
}

export function skillEngine(skill: Skill): SkillEngine | undefined {
    const engine = skillMetadata(skill).engine;
    return engine === "lite" || engine === "babylonjs" || engine === "both" ? engine : undefined;
}
