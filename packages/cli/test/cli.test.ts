import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadProjectConfig } from "@babylon-skills/shared";
import { CORE_SKILL, INDEX_FILE, loadBundle, type Bundle, type BundleIndex } from "../src/bundle.ts";
import { run, type CliEnv } from "../src/cli.ts";
import { manifestFileName, readManifest } from "../src/installer.ts";
import { prepareBundle } from "../src/prepare.ts";
import { resolvePlacements } from "../src/targets.ts";

const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
const temps: string[] = [];
const tempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "babylon-skills-cli-"));
    temps.push(dir);
    return dir;
};
afterEach(() => {
    while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

let bundleDir: string;
let bundle: Bundle;
beforeAll(() => {
    bundleDir = mkdtempSync(join(tmpdir(), "babylon-skills-bundle-"));
    prepareBundle(repoRoot, bundleDir);
    bundle = loadBundle(bundleDir);
    return () => rmSync(bundleDir, { recursive: true, force: true });
});

interface Result {
    code: number;
    out: string;
    err: string;
}

function cli(args: string[], project: string, home = join(project, "home"), use = bundle): Result {
    const out: string[] = [];
    const err: string[] = [];
    const env: CliEnv = { out: (l) => out.push(l), err: (l) => err.push(l), cwd: project, home, bundle: use };
    const code = run(args, env);
    return { code, out: out.join("\n"), err: err.join("\n") };
}

const skillDirs = (folder: string): string[] =>
    existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];

describe("bundle", () => {
    it("ships every skill with names from config/project.json", () => {
        const config = loadProjectConfig(repoRoot);
        expect(bundle.packages).toEqual(config.packages);
        expect(bundle.skills.map((s) => s.name)).toContain(CORE_SKILL);
        expect(bundle.skills.length).toBe(skillDirs(join(repoRoot, "skills")).length);
        const pkg = JSON.parse(readFileSync(join(repoRoot, "packages", "cli", "package.json"), "utf8")) as { name: string; version: string; bin: Record<string, string> };
        expect(pkg.name).toBe(config.packages.cli);
        expect(Object.keys(pkg.bin)).toEqual([config.packages.cli]);
        expect(pkg.version).toBe(config.version);
    });
});

describe("target folders", () => {
    it("shares one copy between tools that discover the same folder", () => {
        const all = resolvePlacements(["copilot", "claude", "codex", "cursor", "gemini", "agents"], "project", "/p");
        expect(all.map((p) => p.folder)).toEqual([".claude/skills", ".agents/skills"]);
        expect(resolvePlacements(["copilot"], "project", "/p").map((p) => p.folder)).toEqual([".github/skills"]);
        expect(resolvePlacements(["copilot", "codex"], "project", "/p").map((p) => p.folder)).toEqual([".agents/skills"]);
        // Copilot doesn't read ~/.claude/skills, so user scope needs both folders.
        expect(resolvePlacements(["copilot", "claude"], "user", "/h").map((p) => p.folder)).toEqual([".claude/skills", ".copilot/skills"]);
    });
});

describe("install", () => {
    it("installs every skill into the de-duplicated folders with a manifest", () => {
        const project = tempDir();
        const result = cli(["install"], project);
        expect(result.code).toBe(0);
        expect(existsSync(join(project, ".github"))).toBe(false);
        for (const folder of [".claude/skills", ".agents/skills"]) {
            const path = join(project, folder);
            expect(skillDirs(path)).toEqual(bundle.skills.map((s) => s.name).sort());
            const manifest = readManifest(path, bundle)!;
            expect(Object.keys(manifest.skills).sort()).toEqual(bundle.skills.map((s) => s.name).sort());
        }
        expect(readFileSync(join(project, ".claude/skills/lite-physics/SKILL.md"), "utf8")).toBe(readFileSync(join(repoRoot, "skills/lite-physics/SKILL.md"), "utf8"));
    });

    it("installs into the home directory for user scope", () => {
        const project = tempDir();
        const home = join(project, "home");
        expect(cli(["install", "--scope", "user", "--target", "copilot", "--only", "lite-physics"], project, home).code).toBe(0);
        expect(skillDirs(join(home, ".copilot/skills"))).toEqual([CORE_SKILL, "lite-physics"]);
        expect(existsSync(join(project, ".github"))).toBe(false);
    });

    it("limits skills with --only but always adds the core rules", () => {
        const project = tempDir();
        expect(cli(["install", "--target", "claude", "--only", "lite-phys*,choose-babylon-engine"], project).code).toBe(0);
        expect(skillDirs(join(project, ".claude/skills"))).toEqual([CORE_SKILL, "choose-babylon-engine", "lite-physics"]);

        const typo = cli(["install", "--only", "lite-physix"], project);
        expect(typo.code).toBe(1);
        expect(typo.err).toContain('"lite-physix"');
    });

    it("writes nothing on a dry run", () => {
        const project = tempDir();
        const result = cli(["install", "--dry-run", "--dir", "app"], project);
        expect(result.code).toBe(0);
        expect(result.out).toContain("would be installed");
        expect(readdirSync(project)).toEqual([]);
    });

    it("never overwrites a file the user changed unless --force is given", () => {
        const project = tempDir();
        cli(["install", "--target", "claude", "--only", "lite-physics"], project);
        const edited = join(project, ".claude/skills/lite-physics/SKILL.md");
        writeFileSync(edited, "my notes\n");
        // An untracked file that collides with a shipped one is also the user's.
        const foreign = join(project, ".claude/skills/lite-materials/SKILL.md");
        mkdirSync(join(foreign, ".."), { recursive: true });
        writeFileSync(foreign, "hand-written\n");

        const blocked = cli(["install", "--target", "claude", "--only", "lite-physics,lite-materials"], project);
        expect(blocked.code).toBe(1);
        expect(blocked.out).toContain("skipped    lite-physics");
        expect(blocked.out).toContain("skipped    lite-materials");
        expect(readFileSync(edited, "utf8")).toBe("my notes\n");
        expect(readFileSync(foreign, "utf8")).toBe("hand-written\n");
        // A skill with any conflict is left alone entirely, so it isn't half-updated.
        expect(existsSync(join(project, ".claude/skills/lite-materials/assets"))).toBe(false);

        expect(cli(["install", "--target", "claude", "--only", "lite-physics,lite-materials", "--force"], project).code).toBe(0);
        expect(readFileSync(edited, "utf8")).toBe(readFileSync(join(repoRoot, "skills/lite-physics/SKILL.md"), "utf8"));
        expect(readFileSync(foreign, "utf8")).toBe(readFileSync(join(repoRoot, "skills/lite-materials/SKILL.md"), "utf8"));
    });
});

/** A copy of the bundle where one skill changed, one was dropped and one file moved. */
function nextVersion(): Bundle {
    const dir = tempDir();
    prepareBundle(repoRoot, dir);
    const indexPath = join(dir, INDEX_FILE);
    const index = JSON.parse(readFileSync(indexPath, "utf8")) as BundleIndex;
    index.version = "9.9.9";
    writeFileSync(join(dir, "skills/lite-physics/SKILL.md"), "new physics\n");
    const physics = index.skills.find((s) => s.name === "lite-physics")!;
    rmSync(join(dir, "skills/lite-physics/assets/main.ts"));
    mkdirSync(join(dir, "skills/lite-physics/references"), { recursive: true });
    writeFileSync(join(dir, "skills/lite-physics/references/new.md"), "added\n");
    physics.files = ["SKILL.md", "references/new.md"];
    index.skills = index.skills.filter((s) => s.name !== "lite-navigation");
    writeFileSync(indexPath, JSON.stringify(index));
    return loadBundle(dir);
}

describe("update", () => {
    it("re-installs what the manifest lists, removing files and skills that are no longer shipped", () => {
        const project = tempDir();
        cli(["install", "--target", "codex", "--only", "lite-physics,lite-navigation,lite-materials"], project);
        const folder = join(project, ".agents/skills");
        writeFileSync(join(folder, "lite-materials/SKILL.md"), "edited\n");
        writeFileSync(join(folder, "lite-physics/my-notes.md"), "keep me\n");

        const result = cli(["update"], project, undefined, nextVersion());
        expect(result.code).toBe(1);
        expect(result.out).toContain("updated    lite-physics");
        expect(result.out).toContain("removed    lite-navigation");
        expect(result.out).toContain("skipped    lite-materials");
        expect(readFileSync(join(folder, "lite-physics/SKILL.md"), "utf8")).toBe("new physics\n");
        expect(readFileSync(join(folder, "lite-physics/references/new.md"), "utf8")).toBe("added\n");
        expect(existsSync(join(folder, "lite-physics/assets"))).toBe(false);
        expect(readFileSync(join(folder, "lite-physics/my-notes.md"), "utf8")).toBe("keep me\n");
        expect(existsSync(join(folder, "lite-navigation"))).toBe(false);
        expect(readFileSync(join(folder, "lite-materials/SKILL.md"), "utf8")).toBe("edited\n");
        // Only skills that were installed are updated.
        expect(skillDirs(folder)).toEqual([CORE_SKILL, "lite-materials", "lite-physics"]);
        expect(readManifest(folder, bundle)!.version).toBe("9.9.9");
    });

    it("reports when nothing is installed", () => {
        const project = tempDir();
        const result = cli(["update"], project);
        expect(result.code).toBe(0);
        expect(result.out).toContain("Nothing installed");
    });
});

describe("uninstall", () => {
    it("removes only recorded, unmodified files", () => {
        const project = tempDir();
        cli(["install"], project);
        const claude = join(project, ".claude/skills");
        mkdirSync(join(claude, "my-own-skill"));
        writeFileSync(join(claude, "my-own-skill/SKILL.md"), "mine\n");
        writeFileSync(join(claude, "lite-physics/SKILL.md"), "edited\n");

        const dry = cli(["uninstall", "--dry-run"], project);
        expect(dry.out).toContain("would be removed");
        expect(skillDirs(claude)).toContain("lite-materials");

        const result = cli(["uninstall"], project);
        expect(result.code).toBe(1);
        expect(skillDirs(claude)).toEqual(["lite-physics", "my-own-skill"]);
        expect(readdirSync(join(claude, "lite-physics"))).toEqual(["SKILL.md"]);
        expect(readManifest(claude, bundle)!.skills).toHaveProperty("lite-physics");
        expect(existsSync(join(project, ".agents"))).toBe(false);

        expect(cli(["uninstall", "--force"], project).code).toBe(0);
        expect(skillDirs(claude)).toEqual(["my-own-skill"]);
        expect(existsSync(join(claude, manifestFileName(bundle)))).toBe(false);
    });

    it("can remove a subset of skills", () => {
        const project = tempDir();
        cli(["install", "--target", "claude", "--only", "lite-*"], project);
        expect(cli(["uninstall", "--only", "lite-physics"], project).code).toBe(0);
        const folder = join(project, ".claude/skills");
        expect(skillDirs(folder)).not.toContain("lite-physics");
        expect(skillDirs(folder)).toContain("lite-materials");
    });
});

describe("mcp", () => {
    it("prints the server config and merges it into existing files", () => {
        const project = tempDir();
        mkdirSync(join(project, ".cursor"));
        writeFileSync(join(project, ".cursor/mcp.json"), JSON.stringify({ mcpServers: { other: { command: "x" } }, extra: true }));

        const printed = cli(["mcp", "--target", "cursor"], project);
        expect(printed.out).toContain(`"${bundle.packages.mcp}"`);
        expect(printed.out).toContain("provisional");
        expect(JSON.parse(readFileSync(join(project, ".cursor/mcp.json"), "utf8")).mcpServers).not.toHaveProperty(bundle.pluginName);

        expect(cli(["mcp", "--target", "cursor,codex,claude", "--write"], project).code).toBe(0);
        const cursor = JSON.parse(readFileSync(join(project, ".cursor/mcp.json"), "utf8"));
        expect(cursor.extra).toBe(true);
        expect(cursor.mcpServers.other).toEqual({ command: "x" });
        expect(cursor.mcpServers[bundle.pluginName]).toEqual({ command: "npx", args: ["-y", bundle.packages.mcp] });
        expect(JSON.parse(readFileSync(join(project, ".mcp.json"), "utf8")).mcpServers[bundle.pluginName].type).toBe("stdio");

        const again = cli(["mcp", "--target", "codex", "--write"], project);
        expect(again.out).toContain("already defines");
        const toml = readFileSync(join(project, ".codex/config.toml"), "utf8");
        expect(toml.match(/\[mcp_servers\./g)).toHaveLength(1);
    });

    it("leaves Claude Code's user config to its own CLI", () => {
        const project = tempDir();
        const result = cli(["mcp", "--target", "claude", "--scope", "user", "--write"], project);
        expect(result.out).toContain(`claude mcp add --scope user ${bundle.pluginName}`);
        expect(existsSync(join(project, "home"))).toBe(false);
    });
});
