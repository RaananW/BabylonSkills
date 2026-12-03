import type { CodeEngine, SkillEngine } from "./skills.ts";
import type { CodeBlock } from "./markdown.ts";

export interface ForbiddenRule {
    id: string;
    pattern: RegExp;
    message: string;
    engines: readonly CodeEngine[];
}

const ALL: readonly CodeEngine[] = ["lite", "babylonjs"];

export const FORBIDDEN_RULES: readonly ForbiddenRule[] = [
    {
        id: "no-threejs",
        pattern: /\bfrom\s*["']three(?:\/[^"']*)?["']|\b(?:require|import)\(\s*["']three(?:\/[^"']*)?["']\s*\)/,
        message: "three.js is not allowed; use Babylon Lite (or Babylon.js when Lite cannot do it).",
        engines: ALL,
    },
    {
        id: "no-babylon-global",
        pattern: /\bBABYLON\./,
        message: "Don't use the BABYLON global; import from ES modules (`@babylonjs/lite` or `@babylonjs/core/...`).",
        engines: ALL,
    },
    {
        id: "no-babylonjs-umd",
        pattern: /\bfrom\s*["']babylonjs(?:-[a-z-]+)?["']/,
        message: "Don't use the legacy UMD `babylonjs` packages; use `@babylonjs/core` ES modules.",
        engines: ALL,
    },
    {
        id: "no-raw-webgl",
        pattern: /\.getContext\(\s*["'](?:webgl2?|experimental-webgl)["']/,
        message: "Don't create raw WebGL contexts; let the Babylon engine own the canvas.",
        engines: ALL,
    },
    {
        id: "no-raw-webgpu-bootstrap",
        pattern: /navigator\.gpu\.requestAdapter\s*\(|\.getContext\(\s*["']webgpu["']\s*\)/,
        message: "Don't hand-roll WebGPU device or canvas setup; use `createEngine` (Lite) or `WebGPUEngine` (Babylon.js).",
        engines: ALL,
    },
    {
        id: "lite-no-babylonjs-imports",
        pattern: /\bfrom\s*["']@babylonjs\/(?!lite["']|havok["']|inspector\/lite["'])[^"']+["']/,
        message: "Lite code must import from `@babylonjs/lite` (plus optional `@babylonjs/havok`, or `@babylonjs/inspector/lite` for Inspector Lite), not other @babylonjs packages.",
        engines: ["lite"],
    },
    {
        id: "lite-no-class-api",
        pattern:
            /\bnew\s+(?:Scene|Engine|WebGPUEngine|NullEngine|ArcRotateCamera|FreeCamera|UniversalCamera|HemisphericLight|DirectionalLight|PointLight|SpotLight|Vector3|Color3|Color4|Matrix|Quaternion|StandardMaterial|PBRMaterial|ShaderMaterial|Mesh|TransformNode)\s*\(/,
        message: "Babylon Lite has no classes; use its factory functions (e.g. `createEngine`, `createSceneContext`, `createSphere`).",
        engines: ["lite"],
    },
    {
        id: "lite-no-builder-api",
        pattern: /\b(?:MeshBuilder|SceneLoader)\./,
        message: "`MeshBuilder`/`SceneLoader` are Babylon.js APIs; in Lite use `createBox`/`createSphere`/`loadGltf`.",
        engines: ["lite"],
    },
    {
        id: "lite-no-render-loop",
        pattern: /\.runRenderLoop\s*\(|\bscene\.render\s*\(/,
        message: "Lite has no `runRenderLoop`/`scene.render`; call `registerScene` then `startEngine`.",
        engines: ["lite"],
    },
    {
        id: "lite-no-mesh-name-arg",
        pattern: /\bcreate(?:Box|Capsule|Cylinder|Disc|Ground|GroundFromHeightMap|Plane|Polyhedron|Ribbon|Sphere|Torus|TorusKnot|Tube|Lines|LineSystem|DashedLines|ExtrudeShape)\(\s*["'`]/,
        message: "Lite mesh factories take the engine first and have no name argument: `createBox(engine, { size: 1 })`.",
        engines: ["lite"],
    },
    {
        id: "lite-no-instanced-mesh",
        pattern: /\bInstancedMesh\b|\.createInstance\s*\(/,
        message: "Lite does not implement InstancedMesh; use thin instances (`setThinInstances`).",
        engines: ["lite"],
    },
];

export interface ForbiddenHit {
    rule: ForbiddenRule;
    /** 1-based line within the scanned code. */
    line: number;
    match: string;
}

/** Scan source for forbidden patterns. Line comments are ignored so prose like `// not MeshBuilder.` is allowed. */
export function findForbidden(code: string, engine: CodeEngine): ForbiddenHit[] {
    const hits: ForbiddenHit[] = [];
    const lines = code.split("\n");
    lines.forEach((raw, index) => {
        const line = raw.replace(/(^|[^:"'`])\/\/.*$/, "$1");
        for (const rule of FORBIDDEN_RULES) {
            if (!rule.engines.includes(engine)) continue;
            const match = rule.pattern.exec(line);
            if (match) hits.push({ rule, line: index + 1, match: match[0] });
        }
    });
    return hits;
}

const SCANNED_LANGS = new Set(["ts", "typescript", "tsx", "js", "javascript", "jsx", "mjs", "html"]);
const CHECKED_LANGS = new Set(["ts", "typescript"]);

export function isScannedLang(lang: string): boolean {
    return SCANNED_LANGS.has(lang);
}

export function isTypeCheckedLang(lang: string): boolean {
    return CHECKED_LANGS.has(lang);
}

/**
 * Which engine a code block targets. An `engine=` fence attribute wins; otherwise the skill's engine.
 * For skills that cover both engines, a block importing `@babylonjs/core` is Babylon.js, anything else is Lite.
 */
export function resolveBlockEngine(block: Pick<CodeBlock, "attrs" | "code">, skillEngine: SkillEngine): CodeEngine {
    const attr = block.attrs.engine;
    if (attr === "lite" || attr === "babylonjs") return attr;
    if (skillEngine !== "both") return skillEngine;
    return /["']@babylonjs\/core(?:\/[^"']*)?["']/.test(block.code) ? "babylonjs" : "lite";
}
