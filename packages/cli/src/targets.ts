import { homedir } from "node:os";
import { join } from "node:path";

export type Scope = "project" | "user";
export type TargetId = "copilot" | "claude" | "codex" | "cursor" | "gemini" | "agents";

export const TARGET_IDS: readonly TargetId[] = ["copilot", "claude", "codex", "cursor", "gemini", "agents"];

interface TargetSpec {
    label: string;
    /**
     * Skill folders the tool discovers, relative to the project root or the home directory. The first entry is
     * where the installer writes when no other selected target already covers the tool.
     */
    reads: Record<Scope, readonly string[]>;
}

// Sources (checked 2026-12-02):
// - Copilot: docs.github.com/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills
// - Claude Code: code.claude.com/docs/en/skills ("Where skills live")
// - Codex: developers.openai.com/codex/skills ("Where Codex loads local skills")
// - Cursor: cursor.com/docs/context/skills ("Skill directories")
// - Gemini CLI: geminicli.com/docs/cli/skills ("Discovery tiers")
export const TARGETS: Record<TargetId, TargetSpec> = {
    copilot: {
        label: "GitHub Copilot",
        reads: { project: [".github/skills", ".claude/skills", ".agents/skills"], user: [".copilot/skills", ".agents/skills"] },
    },
    claude: { label: "Claude Code", reads: { project: [".claude/skills"], user: [".claude/skills"] } },
    codex: { label: "OpenAI Codex", reads: { project: [".agents/skills"], user: [".agents/skills"] } },
    cursor: {
        label: "Cursor",
        reads: {
            project: [".agents/skills", ".cursor/skills", ".claude/skills"],
            user: [".agents/skills", ".cursor/skills", ".claude/skills"],
        },
    },
    gemini: { label: "Gemini CLI", reads: { project: [".agents/skills", ".gemini/skills"], user: [".agents/skills", ".gemini/skills"] } },
    agents: { label: "other .agents/skills tools", reads: { project: [".agents/skills"], user: [".agents/skills"] } },
};

/** Targets that read a single folder are placed first so tools that read several can reuse their folder. */
const PLACEMENT_ORDER: readonly TargetId[] = ["claude", "codex", "agents", "gemini", "cursor", "copilot"];

export interface Placement {
    /** Folder relative to the base directory, POSIX style. */
    folder: string;
    /** Absolute path. */
    path: string;
    targets: TargetId[];
}

export function parseTargets(value: string | undefined): TargetId[] {
    if (!value) return [...TARGET_IDS];
    const out = new Set<TargetId>();
    for (const raw of value.split(",")) {
        const id = raw.trim().toLowerCase();
        if (!id) continue;
        if (id === "all") TARGET_IDS.forEach((t) => out.add(t));
        else if ((TARGET_IDS as readonly string[]).includes(id)) out.add(id as TargetId);
        else throw new Error(`Unknown target "${raw}". Use one of: ${[...TARGET_IDS, "all"].join(", ")}.`);
    }
    if (!out.size) throw new Error("--target needs at least one value.");
    return [...out];
}

export function baseDir(scope: Scope, projectDir: string, home = homedir()): string {
    return scope === "user" ? home : projectDir;
}

/**
 * Choose the fewest folders that every selected tool discovers. A tool whose own folder list already contains a
 * chosen folder doesn't get another copy, which would show up as a duplicate skill.
 */
export function resolvePlacements(targets: readonly TargetId[], scope: Scope, base: string): Placement[] {
    const placements: Placement[] = [];
    for (const id of PLACEMENT_ORDER) {
        if (!targets.includes(id)) continue;
        const reads = TARGETS[id].reads[scope];
        const existing = placements.find((p) => reads.includes(p.folder));
        if (existing) existing.targets.push(id);
        else placements.push({ folder: reads[0]!, path: join(base, ...reads[0]!.split("/")), targets: [id] });
    }
    return placements;
}

/** Every folder any supported tool reads in this scope, for finding existing installs. */
export function knownFolders(scope: Scope): string[] {
    return [...new Set(TARGET_IDS.flatMap((id) => TARGETS[id].reads[scope]))];
}
