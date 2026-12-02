import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface ProjectConfig {
    displayName: string;
    pluginName: string;
    marketplaceName: string;
    version: string;
    description: string;
    keywords: string[];
    license: string;
    owner: { name: string; email?: string; url?: string };
    /** Undecided until the owner is chosen; generated files omit repository URLs while null. */
    repository: string | null;
    homepage: string | null;
    packages: { cli: string; mcp: string };
    /**
     * True once the MCP server package is on npm. Plugin adapters then register it
     * (`npx -y <packages.mcp>@<version>`); while false they ship skills only.
     */
    mcpPublished?: boolean;
}

export function loadProjectConfig(repoRoot: string): ProjectConfig {
    return JSON.parse(readFileSync(join(repoRoot, "config", "project.json"), "utf8")) as ProjectConfig;
}

export function readInstalledVersion(repoRoot: string, packageName: string): string | undefined {
    try {
        const pkg = JSON.parse(readFileSync(join(repoRoot, "node_modules", packageName, "package.json"), "utf8")) as { version?: string };
        return pkg.version;
    } catch {
        return undefined;
    }
}
