import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { skillName, type Skill } from "@babylon-skills/shared";

interface PromptDef {
    name: string;
    title: string;
    description: string;
    /** The single free-text argument and how it is described to the user. */
    arg: { name: string; description: string };
    /** Builds the task text from the argument. */
    task: (arg: string | undefined) => string;
    /** Skills whose text is inlined, in order. Missing skills are skipped, so planned skills are picked up once they exist. */
    skills: string[];
    /** Skills that are only mentioned as resources to read when needed. */
    related: string[];
}

const TOOLS_NOTE =
    "Use the babylon-skills MCP tools while you work: search_babylon_lite_api and get_babylon_lite_api for exact Lite names and options, validate_wgsl for every WGSL shader, and validate_babylon_code on every code block before you present it. Fix everything they report.";

export const PROMPTS: PromptDef[] = [
    {
        name: "start-lite-scene",
        title: "Start a Babylon Lite scene",
        description: "Set up a new Babylon Lite (WebGPU) scene or add one to an existing web app.",
        arg: { name: "goal", description: "What the scene should show or do (optional)" },
        task: (goal) => `Create a Babylon Lite scene${goal ? ` that does the following: ${goal}` : ""}. Follow the create, add, register, start lifecycle and keep the code tree-shakable.`,
        skills: ["babylon-core-rules", "lite-getting-started", "lite-scene-composition"],
        related: ["lite-materials", "lite-lights-shadows", "lite-asset-loading", "lite-debugging"],
    },
    {
        name: "port-babylonjs-to-lite",
        title: "Port Babylon.js code to Babylon Lite",
        description: "Port Babylon.js (@babylonjs/core) code to Babylon Lite, after checking that Lite supports every feature it uses.",
        arg: { name: "code", description: "The Babylon.js code to port, or a description of the project (optional)" },
        task: (code) =>
            `Port this Babylon.js code to Babylon Lite. First list the Babylon.js features it uses and check each one with recommend_babylon_engine; if Lite can't do one of them, stop and explain the options instead of porting. Then rewrite it with Lite's functions (no classes, no MeshBuilder, no new Scene(), no runRenderLoop).${code ? `\n\n${fence(code)}` : ""}`,
        skills: ["babylon-core-rules", "choose-babylon-engine", "lite-port-from-babylonjs", "lite-getting-started"],
        related: ["lite-api-reference", "lite-scene-composition", "lite-materials", "lite-lights-shadows"],
    },
    {
        name: "port-threejs-to-babylon",
        title: "Port three.js code to Babylon",
        description: "Port a three.js scene to Babylon Lite (or Babylon.js when Lite can't do the job).",
        arg: { name: "code", description: "The three.js code to port, or a description of the project (optional)" },
        task: (code) =>
            `Port this three.js code to Babylon Lite, or to Babylon.js only if Lite can't do the job (check with recommend_babylon_engine). Don't keep three.js alongside Babylon, and confirm with the user before replacing an engine in an existing project. Map each three.js concept to the Babylon equivalent rather than translating line by line.${code ? `\n\n${fence(code)}` : ""}`,
        skills: ["babylon-core-rules", "lite-port-from-threejs", "choose-babylon-engine", "lite-getting-started"],
        related: ["lite-scene-composition", "lite-materials", "lite-lights-shadows", "lite-wgsl-shaders", "lite-port-shadertoy"],
    },
    {
        name: "port-shadertoy-to-lite",
        title: "Port a Shadertoy/GLSL effect to Babylon Lite",
        description: "Port a Shadertoy-style GLSL fragment shader to WGSL running fullscreen in Babylon Lite.",
        arg: { name: "code", description: "The GLSL fragment shader to port (optional)" },
        task: (code) =>
            `Port this GLSL fragment shader to WGSL running fullscreen in Babylon Lite, wiring iTime, iResolution and iMouse as uniforms. Validate the WGSL with validate_wgsl (target "effect") before presenting it.${code ? `\n\n${fence(code)}` : ""}`,
        skills: ["babylon-core-rules", "lite-port-shadertoy"],
        related: ["lite-postprocess", "lite-wgsl-shaders"],
    },
    {
        name: "write-lite-wgsl-material",
        title: "Write a WGSL material for Babylon Lite",
        description: "Write a custom WGSL surface material (or a plugin on a built-in material) for Babylon Lite.",
        arg: { name: "effect", description: "The look or behavior the material should have (optional)" },
        task: (effect) =>
            `Write a custom WGSL material for Babylon Lite${effect ? `: ${effect}` : ""}. Prefer a material plugin when the built-in PBR or Standard shading only needs a tweak; otherwise use createShaderMaterial. Validate each shader with validate_wgsl (target "shader-material" with the same attributes, uniforms, samplers and defines you pass to Lite) before presenting it.`,
        skills: ["babylon-core-rules", "lite-wgsl-shaders"],
        related: ["lite-materials", "lite-compute", "lite-postprocess", "lite-debugging"],
    },
];

function fence(code: string): string {
    const ticks = "`".repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    return `${ticks}\n${code}\n${ticks}`;
}

/** Register every workflow prompt. Each returns one user message with the task and the matching skill text. */
export function registerPrompts(server: McpServer, skills: readonly Skill[]): void {
    const byName = new Map(skills.map((s) => [skillName(s), s]));
    for (const def of PROMPTS) {
        server.registerPrompt(def.name, { title: def.title, description: def.description, argsSchema: { [def.arg.name]: z.string().optional().describe(def.arg.description) } }, (args: Record<string, string | undefined>) => {
            const inlined = def.skills.map((n) => byName.get(n)).filter((s): s is Skill => !!s);
            const related = def.related.filter((n) => byName.has(n) && !def.skills.includes(n));
            const parts = [
                def.task(args[def.arg.name]?.trim() || undefined),
                TOOLS_NOTE,
                ...inlined.map((s) => `<skill name="${skillName(s)}">\n${s.body.trim()}\n</skill>`),
            ];
            if (related.length) parts.push(`Read these skills as resources when the task needs them: ${related.map((n) => `babylon-skill://${n}`).join(", ")}.`);
            return { description: def.description, messages: [{ role: "user" as const, content: { type: "text" as const, text: parts.join("\n\n") } }] };
        });
    }
}
