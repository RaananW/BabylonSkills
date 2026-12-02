import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Bundle } from "./bundle.ts";
import type { Scope, TargetId } from "./targets.ts";

export interface McpPlan {
    target: TargetId;
    /** Absolute config file path, or undefined when the tool's own CLI must register the server. */
    file?: string;
    format: "json" | "toml" | "command";
    /** Text to show the user: the config fragment or the command to run. */
    snippet: string;
    entry?: Record<string, unknown>;
}

// Sources (checked 2026-12-02):
// - Copilot CLI: docs.github.com/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers
// - Claude Code: code.claude.com/docs/en/mcp (project .mcp.json; user scope lives in ~/.claude.json, edited via `claude mcp add`)
// - Codex: developers.openai.com/codex/mcp (~/.codex/config.toml or a trusted project's .codex/config.toml)
// - Cursor: cursor.com/docs/context/mcp (.cursor/mcp.json, ~/.cursor/mcp.json)
// - Gemini CLI: geminicli.com/docs/tools/mcp-server (.gemini/settings.json, ~/.gemini/settings.json)
const CONFIG_FILES: Record<Exclude<TargetId, "agents">, Partial<Record<Scope, string>>> = {
    copilot: { project: ".github/mcp.json", user: ".copilot/mcp-config.json" },
    claude: { project: ".mcp.json" },
    codex: { project: ".codex/config.toml", user: ".codex/config.toml" },
    cursor: { project: ".cursor/mcp.json", user: ".cursor/mcp.json" },
    gemini: { project: ".gemini/settings.json", user: ".gemini/settings.json" },
};

export function planMcp(bundle: Bundle, target: TargetId, scope: Scope, base: string): McpPlan {
    if (target === "agents") throw new Error('The "agents" target has no standard MCP configuration file. Pick a specific tool.');
    const server = bundle.pluginName;
    const command = "npx";
    const args = ["-y", bundle.packages.mcp];
    const relative = CONFIG_FILES[target][scope];
    if (!relative) {
        // Claude Code keeps user-scoped servers in ~/.claude.json together with unrelated state; let its CLI edit it.
        return { target, format: "command", snippet: `claude mcp add --scope user ${server} -- ${command} ${args.join(" ")}` };
    }
    const file = join(base, ...relative.split("/"));
    if (target === "codex") {
        const snippet = `[mcp_servers.${server}]\ncommand = ${JSON.stringify(command)}\nargs = [${args.map((a) => JSON.stringify(a)).join(", ")}]\n`;
        return { target, file, format: "toml", snippet };
    }
    const entry: Record<string, unknown> =
        target === "copilot" ? { type: "local", command, args, tools: ["*"] } : target === "claude" ? { type: "stdio", command, args } : { command, args };
    return { target, file, format: "json", entry, snippet: JSON.stringify({ mcpServers: { [server]: entry } }, null, 2) };
}

export type McpWriteResult = "written" | "unchanged" | "exists" | "manual";

/** Merge the server into the tool's config without touching other servers or settings. */
export function writeMcp(bundle: Bundle, plan: McpPlan, force = false): McpWriteResult {
    if (!plan.file) return "manual";
    const server = bundle.pluginName;
    const existing = existsSync(plan.file) ? readFileSync(plan.file, "utf8") : "";
    if (plan.format === "toml") {
        const header = new RegExp(`^\\s*\\[mcp_servers\\.(?:${server}|"${server}")\\]\\s*$`, "m");
        if (header.test(existing)) return "exists";
        mkdirSync(dirname(plan.file), { recursive: true });
        const separator = existing && !existing.endsWith("\n\n") ? (existing.endsWith("\n") ? "\n" : "\n\n") : "";
        writeFileSync(plan.file, `${existing}${separator}${plan.snippet}`);
        return "written";
    }
    let config: Record<string, unknown> = {};
    if (existing.trim()) {
        try {
            config = JSON.parse(existing) as Record<string, unknown>;
        } catch {
            throw new Error(`${plan.file} is not plain JSON (comments?). Add the snippet by hand.`);
        }
        if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error(`${plan.file} must contain a JSON object.`);
    }
    const servers = (config.mcpServers ?? {}) as Record<string, unknown>;
    if (typeof servers !== "object" || Array.isArray(servers)) throw new Error(`${plan.file}: "mcpServers" must be an object.`);
    if (server in servers) {
        if (JSON.stringify(servers[server]) === JSON.stringify(plan.entry)) return "unchanged";
        if (!force) return "exists";
    }
    config.mcpServers = { ...servers, [server]: plan.entry };
    mkdirSync(dirname(plan.file), { recursive: true });
    writeFileSync(plan.file, `${JSON.stringify(config, null, 2)}\n`);
    return "written";
}
