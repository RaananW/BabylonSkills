/**
 * WGSL validation without a browser.
 *
 * Preferred backend: Dawn's Node bindings (the `webgpu` package) on Dawn's `null` backend. It runs Tint,
 * the WGSL compiler in Chrome, and needs no GPU. Because it is a real WebGPU device, Lite's own pipeline
 * code can run against it, so shader-material preludes, entry points and bind-group layouts are checked
 * exactly as Lite builds them.
 * Fallback: naga (the WGSL compiler in Firefox and wgpu) compiled to WebAssembly. It compiles the same
 * modules but can't create pipelines.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export type WgslBackendName = "dawn" | "naga";
export type WgslBackendPreference = WgslBackendName | "auto";

export interface WgslMessage {
    severity: "error" | "warning" | "info";
    message: string;
    /** UTF-16 offset into the compiled code, when the compiler reports one. */
    offset?: number;
}

interface CompileResult {
    messages: WgslMessage[];
}

interface ModuleHandle {
    label: string;
    code: string;
    /** Real module on Dawn; undefined on the recording-only device. */
    gpu?: GPUShaderModule;
}

export interface WgslBackend {
    name: WgslBackendName;
    /** Human-readable compiler identity for reports. */
    label: string;
    compile(code: string): Promise<CompileResult>;
    /** Run `build` against a device facade that records every shader module it creates, then compile them. */
    capture(build: (device: GPUDevice) => void): Promise<CapturedRun>;
}

export interface CapturedRun {
    modules: { label: string; code: string; result: CompileResult }[];
    /** Pipeline or layout validation error, only reported when every module compiled. */
    pipelineError?: string;
    /** True when pipelines were validated by a real WebGPU implementation. */
    pipelinesChecked: boolean;
}

/** WGSL `enable` extensions and the device feature each needs. */
const ENABLE_FEATURES: Record<string, GPUFeatureName> = {
    f16: "shader-f16",
    subgroups: "subgroups",
    clip_distances: "clip-distances",
    dual_source_blending: "dual-source-blending",
    primitive_index: "primitive-index",
};

/** Features Lite requests by default when the adapter has them (engine/device.js OPTIONAL_DEVICE_FEATURES). */
const LITE_DEFAULT_FEATURES = new Set<string>(["float32-filterable", "texture-compression-astc", "texture-compression-bc", "texture-compression-etc2", "texture-compression-unaligned", "timestamp-query", "primitive-index"]);

/** Notes for `enable` directives that need device features Lite doesn't request by default. */
export function featureNotes(code: string): string[] {
    const notes: string[] = [];
    for (const match of code.matchAll(/^\s*enable\s+([\w\s,]+);/gm)) {
        for (const ext of match[1]!.split(",").map((s) => s.trim())) {
            const feature = ENABLE_FEATURES[ext];
            if (!feature) continue;
            notes.push(
                LITE_DEFAULT_FEATURES.has(feature)
                    ? `\`enable ${ext};\` needs the "${feature}" device feature. Lite requests it automatically when the adapter has it; check with hasEngineFeature(engine, "${feature}").`
                    : `\`enable ${ext};\` needs the "${feature}" device feature, which Lite doesn't request by default. Create the engine with createEngineWithFeatures(canvas, { requiredFeatures: ["${feature}"] }).`,
            );
        }
    }
    return notes;
}

// ---------------------------------------------------------------------------------------------
// Dawn

async function createDawnBackend(): Promise<WgslBackend> {
    const mod = (await import("webgpu")) as { create(flags: string[]): GPU };
    const gpu = mod.create(["backend=null"]);
    const adapter = await gpu.requestAdapter();
    if (!adapter) throw new Error("Dawn's null backend returned no adapter.");
    const wanted = [...new Set([...Object.values(ENABLE_FEATURES), ...LITE_DEFAULT_FEATURES])] as GPUFeatureName[];
    let device: GPUDevice | undefined;
    const getDevice = async (): Promise<GPUDevice> => {
        if (device) return device;
        const created = await adapter.requestDevice({ requiredFeatures: wanted.filter((f) => adapter.features.has(f)) });
        // Dawn prints uncaught errors to stdout, which would corrupt the MCP stdio stream. Every call below
        // runs inside error scopes; this handler is a second guard.
        created.onuncapturederror = (event) => event.preventDefault();
        void created.lost.then(() => {
            if (device === created) device = undefined;
        });
        device = created;
        return created;
    };
    // Keep `gpu` reachable for the device's lifetime (dawn.node tears down when it is collected).
    const keepAlive = { gpu };

    const messagesOf = async (module: GPUShaderModule): Promise<WgslMessage[]> =>
        (await module.getCompilationInfo()).messages.map((m) => ({ severity: m.type, message: m.message, offset: m.offset }));

    const withScopes = async <T>(dev: GPUDevice, run: () => T): Promise<{ value?: T; error?: string; thrown?: unknown }> => {
        dev.pushErrorScope("internal");
        dev.pushErrorScope("validation");
        let value: T | undefined;
        let thrown: unknown;
        try {
            value = run();
        } catch (e) {
            thrown = e;
        }
        const validation = await dev.popErrorScope();
        const internal = await dev.popErrorScope();
        return { value, thrown, error: (validation ?? internal)?.message };
    };

    return {
        name: "dawn",
        label: `Tint via Dawn (webgpu ${packageVersion("webgpu") ?? "?"}, the WGSL compiler in Chrome)`,
        async compile(code) {
            void keepAlive;
            const dev = await getDevice();
            const { value } = await withScopes(dev, () => dev.createShaderModule({ code }));
            return { messages: value ? await messagesOf(value) : [{ severity: "error", message: "Dawn could not create the shader module." }] };
        },
        async capture(build) {
            const dev = await getDevice();
            const recorded: ModuleHandle[] = [];
            const facade = new Proxy(dev, {
                get(target, prop) {
                    if (prop === "createShaderModule")
                        return (descriptor: GPUShaderModuleDescriptor) => {
                            const gpuModule = target.createShaderModule(descriptor);
                            recorded.push({ label: descriptor.label ?? "", code: descriptor.code, gpu: gpuModule });
                            return gpuModule;
                        };
                    const value = Reflect.get(target, prop, target) as unknown;
                    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
                },
            });
            const { error, thrown } = await withScopes(dev, () => build(facade));
            if (thrown) throw thrown;
            const modules = await Promise.all(recorded.map(async (m) => ({ label: m.label, code: m.code, result: { messages: await messagesOf(m.gpu!) } })));
            const moduleErrors = modules.some((m) => m.result.messages.some((x) => x.severity === "error"));
            return { modules, pipelineError: moduleErrors ? undefined : error, pipelinesChecked: true };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// naga

async function createNagaBackend(): Promise<WgslBackend> {
    const naga = await import("naga-wasm");
    const compile = async (code: string): Promise<CompileResult> => {
        try {
            naga.validate(naga.parseWgsl(code));
            return { messages: [] };
        } catch (e) {
            const formatted = e instanceof naga.NagaError ? e.formatted : String(e);
            // naga puts the root cause in trailing "= ..." notes.
            const causes = [...formatted.matchAll(/^\s*= (.+)$/gm)].map((m) => m[1]!.trim());
            const message = [e instanceof Error ? e.message : String(e), ...causes].join(": ");
            const at = /wgsl:(\d+):(\d+)/.exec(formatted);
            const offset = at ? offsetOf(code, Number(at[1]), Number(at[2])) : undefined;
            return { messages: [{ severity: "error", message, offset }] };
        }
    };
    return {
        name: "naga",
        label: `naga ${naga.nagaVersion} (naga-wasm; the WGSL compiler in Firefox and wgpu)`,
        compile,
        async capture(build) {
            const recorded: ModuleHandle[] = [];
            build(recordingDevice(recorded));
            const modules = await Promise.all(recorded.map(async (m) => ({ label: m.label, code: m.code, result: await compile(m.code) })));
            return { modules, pipelinesChecked: false };
        },
    };
}

/** A device stand-in that records shader modules and returns inert objects for everything else. */
function recordingDevice(recorded: ModuleHandle[]): GPUDevice {
    const inert = (): object => ({ getBindGroupLayout: () => ({}) });
    const methods: Record<string, unknown> = {
        limits: {},
        features: new Set(),
        createShaderModule: (d: GPUShaderModuleDescriptor) => {
            recorded.push({ label: d.label ?? "", code: d.code });
            return { label: d.label ?? "" };
        },
    };
    return new Proxy({} as GPUDevice, {
        get: (_target, prop) => (typeof prop === "string" && prop in methods ? methods[prop] : typeof prop === "string" && prop.startsWith("create") ? inert : undefined),
    });
}

/** A command encoder that accepts and ignores every call. */
function inertEncoder(): GPUCommandEncoder {
    const pass = new Proxy({}, { get: () => () => undefined });
    return new Proxy({} as GPUCommandEncoder, { get: (_t, prop) => (prop === "beginRenderPass" ? () => pass : () => undefined) });
}

/** Convert a 1-based line and column (in characters) to a UTF-16 offset. */
function offsetOf(code: string, line: number, column: number): number {
    let offset = 0;
    for (let l = 1; l < line; l++) {
        const next = code.indexOf("\n", offset);
        if (next === -1) return code.length;
        offset = next + 1;
    }
    let col = 1;
    while (col < column && offset < code.length && code[offset] !== "\n") {
        offset += (code.codePointAt(offset) ?? 0) > 0xffff ? 2 : 1;
        col++;
    }
    return offset;
}

// ---------------------------------------------------------------------------------------------
// Backend selection

export interface BackendStatus {
    backend?: WgslBackend;
    /** Why the preferred backend(s) failed to load. */
    problems: string[];
}

const backends = new Map<WgslBackendPreference, Promise<BackendStatus>>();

/** Load a WGSL compiler: Dawn first (unless overridden by `BABYLON_SKILLS_WGSL_VALIDATOR`), then naga. */
export function loadWgslBackend(preference: WgslBackendPreference = envPreference()): Promise<BackendStatus> {
    let pending = backends.get(preference);
    if (!pending) {
        pending = (async () => {
            const problems: string[] = [];
            const order: WgslBackendName[] = preference === "auto" ? ["dawn", "naga"] : [preference];
            for (const name of order) {
                try {
                    return { backend: await (name === "dawn" ? createDawnBackend() : createNagaBackend()), problems };
                } catch (e) {
                    problems.push(`${name === "dawn" ? "Dawn (the optional `webgpu` package)" : "naga (`naga-wasm`)"} could not load: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
                }
            }
            return { problems };
        })();
        backends.set(preference, pending);
    }
    return pending;
}

function envPreference(): WgslBackendPreference {
    const value = process.env.BABYLON_SKILLS_WGSL_VALIDATOR?.toLowerCase();
    return value === "dawn" || value === "naga" ? value : "auto";
}

export function unavailableMessage(status: BackendStatus): string {
    return [
        "WGSL was not validated: no WGSL compiler could load on this platform.",
        ...status.problems.map((p) => `- ${p}`),
        "Install the server's dependencies again (`webgpu` provides Dawn for macOS, Linux and Windows on x64/arm64; `naga-wasm` runs anywhere Node runs WebAssembly), or check the shader in a browser with device.createShaderModule(...).getCompilationInfo().",
    ].join("\n");
}

function packageVersion(name: string): string | undefined {
    try {
        const require = createRequire(import.meta.url);
        let dir = require.resolve(name);
        for (let i = 0; i < 4; i++) {
            dir = join(dir, "..");
            try {
                const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string; version?: string };
                if (pkg.name === name) return pkg.version;
            } catch {
                // keep walking up
            }
        }
    } catch {
        // not installed
    }
    return undefined;
}

// ---------------------------------------------------------------------------------------------
// Lite assembly: reproduce exactly what Lite hands to createShaderModule, using Lite's own code.

export type LiteShaderKind = "shader-material" | "compute" | "effect";

export interface ShaderMaterialInput {
    name?: string;
    vertexSource: string;
    fragmentSource: string;
    attributes: readonly string[];
    uniforms?: readonly unknown[];
    samplers?: readonly unknown[];
    storageBuffers?: readonly unknown[];
    defines?: Record<string, boolean | number>;
    /** Formats passed to setShaderAttributeFormats, which change the generated VertexInput types. */
    attributeFormats?: Record<string, string>;
}

/** A Lite compute binding helper call, e.g. `computeStorageBufferBinding("data", { group: 0, binding: 0 })`. */
export interface ComputeBindingCall {
    helper: string;
    name: string;
    options: Record<string, unknown>;
}

export interface ComputeInput {
    name?: string;
    computeSource: string;
    entryPoint?: string;
    /** Binding declarations; Lite builds an explicit pipeline layout from them unless `automaticLayout` is set. */
    bindings?: readonly ComputeBindingCall[];
    automaticLayout?: boolean;
}

export interface EffectInput {
    name?: string;
    fragmentWGSL: string;
    vertexWGSL?: string;
    /** EffectBindingLayout objects, as passed to createEffectWrapper. */
    bindings?: readonly Record<string, unknown>[];
}

type LiteIndex = {
    createShaderMaterial(options: unknown): unknown;
    createComputeShader(engine: unknown, options: unknown): unknown;
    setShaderAttributeFormats?(material: unknown, formats: unknown): void;
    createEffectWrapper(engine: unknown, options: unknown): unknown;
    decodeError?(error: unknown): string;
} & Record<string, unknown>;
type ShaderPipelineModule = {
    getOrCreateShaderPipelineBindings(engine: unknown, material: unknown): unknown;
    getOrCreateShaderPipeline(engine: unknown, sig: unknown, material: unknown, bindings: unknown): unknown;
};
type ComputeShaderModule = { _getComputePipeline(shader: unknown): unknown };
type EffectRendererModule = { recordEffectToTexture(wrapper: unknown, encoder: unknown, view: unknown, format: GPUTextureFormat): void };

export interface LiteKit {
    version: string;
    index: LiteIndex;
    shaderPipeline?: ShaderPipelineModule;
    computeShader?: ComputeShaderModule;
    effectRenderer?: EffectRendererModule;
    /** Why parts of Lite's internals couldn't be loaded (the matching shader kind can't be validated). */
    problems: Partial<Record<LiteShaderKind, string>>;
}

const kits = new Map<string, Promise<LiteKit>>();

/** Load the Lite modules that assemble WGSL, from the given `@babylonjs/lite` package directory. */
export function loadLiteKit(liteDir: string): Promise<LiteKit> {
    let pending = kits.get(liteDir);
    if (!pending) {
        pending = (async () => {
            const lib = (file: string) => pathToFileURL(join(liteDir, "lib", file)).href;
            const version = (JSON.parse(readFileSync(join(liteDir, "package.json"), "utf8")) as { version: string }).version;
            installWebGpuFlagGlobals();
            const index = (await import(lib("index.js"))) as LiteIndex;
            const kit: LiteKit = { version, index, problems: {} };
            try {
                const mod = (await import(lib("material/shader/shader-pipeline.js"))) as Partial<ShaderPipelineModule>;
                if (typeof mod.getOrCreateShaderPipeline !== "function" || typeof mod.getOrCreateShaderPipelineBindings !== "function") throw new Error("pipeline functions not found");
                kit.shaderPipeline = mod as ShaderPipelineModule;
            } catch (e) {
                kit.problems["shader-material"] = `this @babylonjs/lite ${version} build doesn't expose its shader-material pipeline the way this server expects (${errorText(e)})`;
            }
            try {
                const mod = (await import(lib("compute/compute-shader.js"))) as Partial<ComputeShaderModule>;
                if (typeof mod._getComputePipeline !== "function") throw new Error("_getComputePipeline not found");
                kit.computeShader = mod as ComputeShaderModule;
            } catch (e) {
                kit.problems.compute = `this @babylonjs/lite ${version} build doesn't expose its compute pipeline the way this server expects (${errorText(e)})`;
            }
            try {
                const mod = (await import(lib("effect/effect-renderer.js"))) as Partial<EffectRendererModule>;
                if (typeof mod.recordEffectToTexture !== "function") throw new Error("recordEffectToTexture not found");
                kit.effectRenderer = mod as EffectRendererModule;
            } catch (e) {
                kit.problems.effect = `this @babylonjs/lite ${version} build doesn't expose its effect pipeline the way this server expects (${errorText(e)})`;
            }
            return kit;
        })();
        kits.set(liteDir, pending);
    }
    return pending;
}

/** Lite reads the WebGPU flag namespaces from globalThis when its modules load; Node has none. Values are from the WebGPU spec. */
function installWebGpuFlagGlobals(): void {
    const flags: Record<string, Record<string, number>> = {
        GPUBufferUsage: { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 },
        GPUTextureUsage: { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 },
        GPUShaderStage: { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 },
        GPUColorWrite: { RED: 1, GREEN: 2, BLUE: 4, ALPHA: 8, ALL: 15 },
        GPUMapMode: { READ: 1, WRITE: 2 },
    };
    const target = globalThis as Record<string, unknown>;
    for (const [name, values] of Object.entries(flags)) target[name] ??= Object.freeze(values);
}

function errorText(e: unknown): string {
    return e instanceof Error ? e.message.split("\n")[0]! : String(e);
}

/** One user-written WGSL string inside the code Lite compiles. */
export interface SourceSlot {
    /** Option name, e.g. `fragmentSource`. */
    key: string;
    text: string;
}

export interface LiteValidation {
    /** Problems mapped back to user sources (`slot` set) or to Lite-generated code (`slot` undefined). */
    problems: { slot?: string; line?: number; column?: number; severity: WgslMessage["severity"]; message: string; excerpt?: string }[];
    notes: string[];
    pipelinesChecked: boolean;
}

/** Run Lite's own shader assembly for `kind` against the backend and map messages to the user's sources. */
export async function validateLiteShader(backend: WgslBackend, kit: LiteKit, kind: LiteShaderKind, input: ShaderMaterialInput | ComputeInput | EffectInput): Promise<LiteValidation> {
    const problem = kit.problems[kind];
    if (problem) throw new Error(`Can't validate a Lite ${kind} shader: ${problem}.`);
    const slots: SourceSlot[] = [];
    let build: (device: GPUDevice) => void;
    if (kind === "shader-material") {
        const opts = input as ShaderMaterialInput;
        slots.push({ key: "vertexSource", text: opts.vertexSource }, { key: "fragmentSource", text: opts.fragmentSource });
        const { attributeFormats, ...materialOptions } = opts;
        const material = liteCall(kit, () => {
            const created = kit.index.createShaderMaterial(materialOptions);
            if (attributeFormats) {
                if (!kit.index.setShaderAttributeFormats) throw new Error(`setShaderAttributeFormats is not in @babylonjs/lite ${kit.version}`);
                kit.index.setShaderAttributeFormats(created, attributeFormats);
            }
            return created;
        });
        build = (device) =>
            liteCall(kit, () => {
                const engine = { _device: device };
                const bindings = kit.shaderPipeline!.getOrCreateShaderPipelineBindings(engine, material);
                const sig = { _colorFormat: "bgra8unorm", _depthStencilFormat: "depth24plus", _sampleCount: 1 };
                kit.shaderPipeline!.getOrCreateShaderPipeline(engine, sig, material, bindings);
            });
    } else if (kind === "compute") {
        const opts = input as ComputeInput;
        slots.push({ key: "computeSource", text: opts.computeSource });
        const bindings = liteCall(kit, () =>
            (opts.bindings ?? []).map((b) => {
                const helper = kit.index[b.helper];
                if (!/^compute\w*Binding$/.test(b.helper) || typeof helper !== "function") throw new Error(`${b.helper} is not a compute binding helper in @babylonjs/lite ${kit.version}`);
                return (helper as (name: string, options: unknown) => unknown)(b.name, b.options);
            }),
        );
        build = (device) =>
            liteCall(kit, () => {
                const shader = kit.index.createComputeShader({ _device: device }, { name: opts.name, computeSource: opts.computeSource, entryPoint: opts.entryPoint, bindings, automaticLayout: opts.automaticLayout });
                kit.computeShader!._getComputePipeline(shader);
            });
    } else {
        const opts = input as EffectInput;
        if (opts.vertexWGSL !== undefined) slots.push({ key: "vertexWGSL", text: opts.vertexWGSL });
        slots.push({ key: "fragmentWGSL", text: opts.fragmentWGSL });
        build = (device) => {
            // Lite creates the pipeline (with its layout from `bindings`) before it binds resources. Textures are
            // never set here, so errors after pipeline creation are about missing resources, not the shader.
            let pipelineCreated = false;
            const tracked = new Proxy(device, {
                get(target, prop) {
                    const value = Reflect.get(target, prop, target) as unknown;
                    if (prop === "createRenderPipeline")
                        return (descriptor: GPURenderPipelineDescriptor) => {
                            const pipeline = (value as GPUDevice["createRenderPipeline"]).call(target, descriptor);
                            pipelineCreated = true;
                            return pipeline;
                        };
                    return value;
                },
            });
            try {
                liteCall(kit, () => {
                    const wrapper = kit.index.createEffectWrapper({ _device: tracked }, { name: opts.name, fragmentWGSL: opts.fragmentWGSL, vertexWGSL: opts.vertexWGSL, bindings: opts.bindings });
                    kit.effectRenderer!.recordEffectToTexture(wrapper, inertEncoder(), {}, "rgba8unorm");
                });
            } catch (e) {
                if (!pipelineCreated) throw e;
            }
        };
    }

    const run = await backend.capture(build);
    const result: LiteValidation = { problems: [], notes: [], pipelinesChecked: run.pipelinesChecked };
    for (const module of run.modules) {
        for (const message of module.result.messages) result.problems.push(locate(module.code, slots, message));
    }
    if (run.pipelineError) result.problems.push({ severity: "error", message: `Pipeline creation failed: ${firstParagraph(run.pipelineError)}` });
    result.notes.push(...new Set(slots.flatMap((s) => featureNotes(s.text))));
    return result;
}

/** Map a compiler message in assembled code back to the user source it came from. */
function locate(code: string, slots: readonly SourceSlot[], message: WgslMessage): LiteValidation["problems"][number] {
    const text = message.message.split("\n")[0]!;
    if (message.offset === undefined) return { severity: message.severity, message: text };
    // User sources are appended after Lite's prelude (`${prelude} ${source}`); pick the latest one that contains the offset.
    let best: { slot: SourceSlot; start: number } | undefined;
    for (const slot of slots) {
        if (!slot.text) continue;
        const start = code.lastIndexOf(slot.text);
        if (start === -1 || message.offset < start || message.offset > start + slot.text.length) continue;
        if (!best || start > best.start) best = { slot, start };
    }
    if (best) {
        const { line, column, excerpt } = position(best.slot.text, message.offset - best.start);
        return { slot: best.slot.key, line, column, severity: message.severity, message: text, excerpt };
    }
    return { severity: message.severity, message: `${text} (in the WGSL Lite generates from your declarations: check attributes, uniforms, samplers, storageBuffers and defines)` };
}

/** 1-based line and column of a UTF-16 offset, plus that source line with a caret. */
export function position(text: string, offset: number): { line: number; column: number; excerpt: string } {
    const before = text.slice(0, offset);
    const line = before.split("\n").length;
    const lineStart = before.lastIndexOf("\n") + 1;
    const lineEnd = text.indexOf("\n", lineStart);
    const source = text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).replace(/\r$/, "");
    const column = offset - lineStart + 1;
    const indent = source.slice(0, column - 1).replace(/[^\t]/g, " ");
    return { line, column, excerpt: `${source}\n${indent}^` };
}

/** Dawn appends " - While calling ..." context to errors; keep the first sentence group. */
function firstParagraph(message: string): string {
    return message.split(/\n\s*-\s*While\b/)[0]!.replace(/""/g, '"').replace(/\s*\n\s*/g, " ").trim();
}

/** Call into Lite, turning numeric Lite errors into readable messages. */
function liteCall<T>(kit: LiteKit, run: () => T): T {
    try {
        return run();
    } catch (e) {
        const decoded = kit.index.decodeError ? kit.index.decodeError(e) : errorText(e);
        throw new LiteOptionsError(`Lite rejected the shader options: ${decoded}`);
    }
}

export class LiteOptionsError extends Error {}

/** Compile a standalone WGSL module and map messages to lines in it. */
export async function validateModule(backend: WgslBackend, code: string): Promise<LiteValidation> {
    const { messages } = await backend.compile(code);
    return {
        problems: messages.map((m) => {
            const text = m.message.split("\n")[0]!;
            if (m.offset === undefined) return { severity: m.severity, message: text };
            const { line, column, excerpt } = position(code, m.offset);
            return { slot: "code", line, column, severity: m.severity, message: text, excerpt };
        }),
        notes: featureNotes(code),
        pipelinesChecked: false,
    };
}
