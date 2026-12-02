import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CORE_SKILL, loadBundle, type Bundle } from "./bundle.ts";
import { install, selectSkills, uninstall, update, type FolderReport } from "./installer.ts";
import { planMcp, writeMcp } from "./mcp.ts";
import { baseDir, knownFolders, parseTargets, resolvePlacements, TARGETS, type Scope, type TargetId } from "./targets.ts";

export interface CliEnv {
    out: (line: string) => void;
    err: (line: string) => void;
    cwd: string;
    home: string;
    bundle?: Bundle;
}

const OPTIONS = {
    target: { type: "string", short: "t" },
    scope: { type: "string", short: "s" },
    only: { type: "string" },
    dir: { type: "string", short: "d" },
    "dry-run": { type: "boolean" },
    force: { type: "boolean" },
    write: { type: "boolean" },
    help: { type: "boolean", short: "h" },
    version: { type: "boolean", short: "v" },
} as const;

function usage(bundle: Bundle): string {
    const cli = bundle.packages.cli;
    return `${bundle.displayName} ${bundle.version}: install Babylon Agent Skills into your coding agent's skill folders.

Usage:
  ${cli} install   [--target <t,...>] [--scope project|user] [--only <glob,...>] [--dir <path>] [--dry-run] [--force]
  ${cli} update    [--target <t,...>] [--scope project|user] [--only <glob,...>] [--dir <path>] [--dry-run] [--force]
  ${cli} uninstall [--target <t,...>] [--scope project|user] [--only <glob,...>] [--dir <path>] [--dry-run] [--force]
  ${cli} list
  ${cli} mcp       --target <t,...> [--scope project|user] [--dir <path>] [--write] [--force]

Targets: copilot, claude, codex, cursor, gemini, agents (other .agents/skills tools), all (default).
  Targets that discover the same folder share one copy, so "all" writes .claude/skills and .agents/skills.
--scope    project (default, under --dir or the current directory) or user (your home directory).
--only     Comma-separated skill names or globs, e.g. "lite-*". ${CORE_SKILL} is always installed.
--dry-run  Show what would change without writing.
--force    Overwrite or delete files you changed since they were installed.
--write    (mcp) Merge the server into the tool's config file instead of only printing it.

update and uninstall act on folders that hold a ${cli} manifest; --target narrows them.`;
}

const csv = (value: string | undefined): string[] | undefined =>
    value
        ?.split(",")
        .map((s) => s.trim())
        .filter(Boolean);

function parseScope(value: string | undefined): Scope {
    if (value === undefined || value === "project") return "project";
    if (value === "user") return "user";
    throw new Error(`Unknown scope "${value}". Use project or user.`);
}

function printReports(env: CliEnv, base: string, reports: FolderReport[], dryRun: boolean, labels?: Map<string, TargetId[]>): number {
    let conflicts = 0;
    const would = dryRun ? "would be " : "";
    for (const folder of reports) {
        const tools = labels?.get(folder.path);
        const shown = relative(base, folder.path) || folder.path;
        env.out(`${shown}${tools ? `  (${tools.map((t) => TARGETS[t].label).join(", ")})` : ""}`);
        const counts = new Map<string, number>();
        for (const skill of folder.skills) {
            counts.set(skill.status, (counts.get(skill.status) ?? 0) + 1);
            if (skill.status === "unchanged") continue;
            if (skill.status === "conflict") {
                conflicts++;
                env.out(`  skipped    ${skill.name}: changed locally (${skill.conflicts.join(", ")})`);
            } else env.out(`  ${(would + skill.status).padEnd(dryRun ? 19 : 10)} ${skill.name}`);
        }
        if (!folder.skills.length) env.out("  nothing to do");
        else env.out(`  ${[...counts].map(([status, n]) => `${n} ${status}`).join(", ")}`);
    }
    if (conflicts) env.err(`${conflicts} skill(s) were left as they are because you changed them. Re-run with --force to overwrite your changes.`);
    return conflicts ? 1 : 0;
}

export function run(argv: readonly string[], env: CliEnv): number {
    const bundle = env.bundle ?? loadBundle();
    let parsed;
    try {
        parsed = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true });
    } catch (error) {
        env.err((error as Error).message);
        env.err(`Run "${bundle.packages.cli} --help" for usage.`);
        return 2;
    }
    const { values, positionals } = parsed;
    const command = positionals[0];
    if (values.version) {
        env.out(bundle.version);
        return 0;
    }
    if (values.help || !command || command === "help") {
        env.out(usage(bundle));
        return command || values.help ? 0 : 2;
    }
    if (positionals.length > 1) {
        env.err(`Unexpected argument "${positionals[1]}".`);
        return 2;
    }

    try {
        const scope = parseScope(values.scope);
        const projectDir = resolve(env.cwd, values.dir ?? ".");
        const base = baseDir(scope, projectDir, env.home);
        const options = { force: !!values.force, dryRun: !!values["dry-run"] };
        const only = csv(values.only);

        switch (command) {
            case "list": {
                env.out(`${bundle.displayName} ${bundle.version}: ${bundle.skills.length} skills\n`);
                const width = Math.max(...bundle.skills.map((s) => s.name.length));
                const engines = { lite: "Babylon Lite", babylonjs: "Babylon.js", both: "Lite + Babylon.js" } as const;
                for (const skill of bundle.skills) {
                    const required = skill.name === CORE_SKILL ? " (always installed)" : "";
                    env.out(`${skill.name.padEnd(width)}  ${engines[skill.engine].padEnd(17)}  ${skill.description}${required}`);
                }
                return 0;
            }
            case "install": {
                const placements = resolvePlacements(parseTargets(values.target), scope, base);
                const skills = selectSkills(bundle, only);
                env.out(`${options.dryRun ? "[dry run] " : ""}Installing ${skills.length} skill(s) into ${scope} scope at ${base}`);
                const reports = install(
                    bundle,
                    placements.map((p) => p.path),
                    skills,
                    options,
                );
                return printReports(env, base, reports, options.dryRun, new Map(placements.map((p) => [p.path, p.targets])));
            }
            case "update":
            case "uninstall": {
                const folders = values.target
                    ? resolvePlacements(parseTargets(values.target), scope, base).map((p) => p.path)
                    : knownFolders(scope).map((f) => join(base, ...f.split("/")));
                const reports = command === "update" ? update(bundle, folders, only, options) : uninstall(bundle, folders, only, options);
                if (!reports.length) {
                    env.out(`Nothing installed by ${bundle.packages.cli} in ${scope} scope at ${base}.`);
                    return 0;
                }
                env.out(`${options.dryRun ? "[dry run] " : ""}${command === "update" ? "Updating" : "Uninstalling"} in ${scope} scope at ${base}`);
                return printReports(env, base, reports, options.dryRun);
            }
            case "mcp": {
                if (!values.target) throw new Error('mcp needs --target, e.g. "--target copilot".');
                const targets = parseTargets(values.target).filter((t) => t !== "agents" || values.target === "agents");
                env.out(`Note: ${bundle.packages.mcp} is a provisional package name and may not be published yet.`);
                for (const target of targets) {
                    const plan = planMcp(bundle, target, scope, base);
                    env.out(`\n# ${TARGETS[target].label}${plan.file ? `: ${plan.file}` : " (run this command)"}`);
                    env.out(plan.snippet.trimEnd());
                    if (values.write) {
                        const result = writeMcp(bundle, plan, options.force);
                        const messages = {
                            written: `Wrote ${plan.file}.`,
                            unchanged: `${plan.file} already has this server.`,
                            exists: `${plan.file} already defines "${bundle.pluginName}" differently. Left unchanged${plan.format === "json" ? "; use --force to replace it" : ""}.`,
                            manual: "Run the command above; this tool's user config is managed by its own CLI.",
                        } as const;
                        env.out(messages[result]);
                    }
                }
                return 0;
            }
            default:
                env.err(`Unknown command "${command}".`);
                env.out(usage(bundle));
                return 2;
        }
    } catch (error) {
        env.err((error as Error).message);
        return 1;
    }
}

export function defaultEnv(): CliEnv {
    return { out: (l) => console.log(l), err: (l) => console.error(l), cwd: process.cwd(), home: homedir() };
}
