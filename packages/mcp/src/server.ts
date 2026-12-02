import { readFileSync } from "node:fs";
import { join } from "node:path";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
    evaluateProbes,
    findForbidden,
    loadSkills,
    skillDescription,
    skillName,
    typecheckUnits,
    type ApiEntry,
    type CodeEngine,
    type FeatureProbe,
} from "@babylon-skills/shared";
import { bundleRoot, ProjectContext, searchApi, suggestNames } from "./context.ts";

const INSTRUCTIONS = `Tools for writing GPU/3D web code with Babylon Lite (@babylonjs/lite, preferred) or Babylon.js (@babylonjs/core).
Babylon Lite has no classes and its API differs from Babylon.js, so never guess Lite names:
1. Use search_babylon_lite_api to find functions, then get_babylon_lite_api for exact signatures and option fields.
2. Run validate_babylon_code on every code block before presenting it, and fix all reported problems.
3. Use recommend_babylon_engine when it is unclear whether Lite supports what the user needs.
Answers come from the @babylonjs/lite version installed in the user's project when there is one.`;

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });

function formatEntry(entry: ApiEntry): string {
    const sigs = entry.signatures.map((s) => `  ${s}`).join("\n");
    return `- ${entry.name} (${entry.kind}, ${entry.category})${entry.deprecated ? " DEPRECATED" : ""}${entry.summary ? `: ${entry.summary}` : ""}\n${sigs}`;
}

export function createServer(projectRoot: string): McpServer {
    const ctx = new ProjectContext(projectRoot);
    const server = new McpServer({ name: "babylon-skills", version: "0.1.0" }, { instructions: INSTRUCTIONS });
    const versionNote = (): string => `@babylonjs/lite ${ctx.apiIndex().version} (${ctx.lite.origin === "project" ? "installed in this project" : "bundled with the server; the project has no @babylonjs/lite"})`;

    server.registerTool(
        "search_babylon_lite_api",
        {
            title: "Search the Babylon Lite API",
            description:
                "Find @babylonjs/lite exports by name or topic (e.g. 'shadow directional', 'thin instances', 'compute storage buffer'). Returns signatures and one-line docs from the installed version.",
            inputSchema: { query: z.string().min(1).describe("Words or a partial identifier"), limit: z.number().int().min(1).max(50).optional() },
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async ({ query, limit }) => {
            const results = searchApi(ctx.apiIndex().entries, query, limit ?? 15);
            if (!results.length) return text(`No @babylonjs/lite exports match "${query}" in ${versionNote()}. Try other words; the feature may not exist in Lite.`);
            return text(`${versionNote()}: ${results.length} match(es)\n\n${results.map(formatEntry).join("\n")}`);
        },
    );

    server.registerTool(
        "get_babylon_lite_api",
        {
            title: "Get Babylon Lite declarations",
            description:
                "Get the full TypeScript declarations (including doc comments and every option field) of @babylonjs/lite exports by exact name. Unknown names return the closest real exports.",
            inputSchema: { names: z.array(z.string().min(1)).min(1).max(20) },
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async ({ names }) => {
            const all = ctx.apiIndex().entries.map((e) => e.name);
            const parts = names.map((name) => {
                const decl = ctx.declarationText(name);
                if (decl) return `## ${name}\n\n\`\`\`ts\n${decl}\n\`\`\``;
                return `## ${name}\n\nNot an export of ${versionNote()}. Closest exports: ${suggestNames(name, all).join(", ")}.`;
            });
            return text(parts.join("\n\n"));
        },
    );

    server.registerTool(
        "validate_babylon_code",
        {
            title: "Validate Babylon code",
            description:
                "Type-check a complete TypeScript module against the Babylon packages installed in the project, and flag forbidden patterns (three.js, the BABYLON global, raw WebGL/WebGPU setup, Babylon.js idioms in Lite code). Call before presenting code.",
            inputSchema: {
                code: z.string().min(1).describe("A complete ES module including its imports"),
                engine: z.enum(["lite", "babylonjs"]).optional().describe("Defaults to lite unless the code imports @babylonjs/core"),
            },
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async ({ code, engine }) => {
            const resolved: CodeEngine = engine ?? (/["']@babylonjs\/core/.test(code) ? "babylonjs" : "lite");
            const forbidden = findForbidden(code, resolved).map((h) => `line ${h.line}: ${h.rule.message} (found \`${h.match}\`)`);
            const diagnostics = typecheckUnits([{ source: "snippet", line: 1, code, engine: resolved, inPlace: false }], ctx.snippetCacheDir(), ctx.compilerOptions());
            const all = ctx.apiIndex().entries.map((e) => e.name);
            const typeErrors = diagnostics.map((d) => {
                const first = d.message.split("\n")[0]!;
                const missing = /has no exported member (?:named )?'([^']+)'/.exec(first)?.[1];
                const hint = missing && resolved === "lite" && !/Did you mean/.test(first) ? ` Closest Lite exports: ${suggestNames(missing, all).join(", ")}.` : "";
                return `line ${d.line}:${d.column}: ${first}${hint}`;
            });
            if (!forbidden.length && !typeErrors.length) return text(`OK: no problems found (${resolved === "lite" ? versionNote() : "Babylon.js"}).`);
            const out = [
                forbidden.length ? `Forbidden patterns:\n${forbidden.map((f) => `- ${f}`).join("\n")}` : "",
                typeErrors.length ? `Type errors:\n${typeErrors.map((e) => `- ${e}`).join("\n")}` : "",
            ].filter(Boolean);
            return text(`${forbidden.length + typeErrors.length} problem(s). Fix them before presenting the code.\n\n${out.join("\n\n")}`);
        },
    );

    server.registerTool(
        "recommend_babylon_engine",
        {
            title: "Recommend Babylon Lite or Babylon.js",
            description:
                "Decide between Babylon Lite and Babylon.js for a list of required features, using the exports of the installed @babylonjs/lite rather than documentation.",
            inputSchema: {
                features: z.array(z.string().min(1)).describe("Required features in plain words, e.g. 'point light shadows', 'WebXR', 'GUI buttons'"),
                needsWebGL: z.boolean().optional().describe("True if the app must run in browsers without WebGPU"),
                existingEngine: z.enum(["none", "lite", "babylonjs", "other"]).optional(),
            },
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async ({ features, needsWebGL, existingEngine }) => {
            const probes = (JSON.parse(readFileSync(join(bundleRoot, "config", "feature-probes.json"), "utf8")) as { probes: FeatureProbe[] }).probes;
            const results = evaluateProbes(ctx.apiIndex(), probes);
            const lines: string[] = [];
            const missing: string[] = [];
            for (const feature of features) {
                const featureWords = new Set(feature.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
                const probe = results
                    .map((r) => ({ r, overlap: r.probe.feature.toLowerCase().split(/[^a-z0-9]+/).filter((w) => featureWords.has(w)).length }))
                    .filter((m) => m.overlap > 0)
                    .sort((a, b) => b.overlap - a.overlap)[0]?.r;
                const related = searchApi(ctx.apiIndex().entries, feature, 4).map((e) => e.name);
                if (probe) {
                    const status = probe.status === "available" ? `available (${probe.found.join(", ")})` : probe.status === "by-design" ? "not planned in Lite (by design)" : "no Lite API found";
                    if (probe.status !== "available") missing.push(feature);
                    lines.push(`- ${feature}: ${status}. Babylon.js: ${probe.probe.babylonjs}.${related.length ? ` Related Lite exports: ${related.join(", ")}.` : ""}`);
                } else {
                    if (!related.length) missing.push(feature);
                    lines.push(`- ${feature}: no known feature entry; ${related.length ? `related Lite exports: ${related.join(", ")} (verify with get_babylon_lite_api)` : "no related Lite exports found"}.`);
                }
            }
            let decision: string;
            if (existingEngine === "lite" || existingEngine === "babylonjs") decision = `Keep ${existingEngine === "lite" ? "Babylon Lite" : "Babylon.js"}; it is already in the project.`;
            else if (existingEngine === "other") decision = "The project uses another engine. Don't add Babylon alongside it; ask the user before porting.";
            else if (needsWebGL) decision = "Use Babylon.js: Babylon Lite is WebGPU-only and has no WebGL fallback.";
            else if (missing.length) decision = `Use Babylon.js, or Babylon Lite if these can be dropped or built another way: ${missing.join(", ")}.`;
            else decision = "Use Babylon Lite: every requested feature has a Lite API.";
            return text(`${decision}\n\nChecked against ${versionNote()}:\n${lines.join("\n")}`);
        },
    );

    const skills = loadSkills(join(bundleRoot, "skills")).skills;
    server.registerResource(
        "babylon-skill",
        new ResourceTemplate("babylon-skill://{name}", {
            list: () => ({
                resources: skills.map((s) => ({ uri: `babylon-skill://${skillName(s)}`, name: skillName(s), description: skillDescription(s), mimeType: "text/markdown" })),
            }),
        }),
        { title: "Babylon skill", description: "SKILL.md of a Babylon skill", mimeType: "text/markdown" },
        async (uri, variables) => {
            const skill = skills.find((s) => skillName(s) === variables.name);
            if (!skill) throw new Error(`Unknown skill: ${String(variables.name)}`);
            return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: skill.raw }] };
        },
    );

    return server;
}
