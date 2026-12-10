import {
    addComputeDispatch,
    addTaskAtStart,
    addToScene,
    attachControl,
    computeStorageBufferBinding,
    computeUniformBufferBinding,
    createArcRotateCamera,
    createComputeBindingSet,
    createComputeDispatch,
    createComputeShader,
    createComputeTask,
    createEngine,
    createMeshFromStorageBuffer,
    createSceneContext,
    createShaderMaterial,
    createStorageBuffer,
    createUniformBuffer,
    disposeEngine,
    disposeScene,
    disposeUniformBuffer,
    onBeforeRender,
    registerScene,
    setShaderAttributeFormats,
    setShaderUniform,
    startEngine,
    stopEngine,
    updateUniformBuffer,
    wgsl,
} from "@babylonjs/lite";
import { bindVisibilityPause, prefersReducedMotion, showFallback } from "../shared/webgpu.js";
import { mountExampleMeta } from "../shared/meta.js";

const GRID_SIZE = 96;
const VERTEX_COUNT = GRID_SIZE * GRID_SIZE;
const VERTEX_STRIDE = 32; // vec4f position + vec4f normal

const computeSource = wgsl`
struct Vertex {
    pos: vec4f,
    norm: vec4f,
}

struct Params {
    time: f32,
    amplitude: f32,
    frequency: f32,
    gridSize: f32,
    swirl: f32,
    _pad0: f32,
    _pad1: f32,
    _pad2: f32,
}

@group(0) @binding(0) var<storage, read_write> vertices: array<Vertex>;
@group(0) @binding(1) var<uniform> params: Params;

fn evalHeight(x: f32, z: f32, t: f32, amp: f32, freq: f32, swirl: f32) -> f32 {
    let r = sqrt(x * x + z * z) + 0.0001;
    let angle = atan2(z, x);
    let ripple = sin(r * freq * 2.1 - t * 2.3 + sin(angle * 3.0 + t * 0.7) * swirl);
    let crossWave = cos(x * freq * 1.15 + t * 1.3) * sin(z * freq * 1.15 - t * 1.1);
    let radialFalloff = exp(-r * r * 0.042);
    return (ripple * 0.65 + crossWave * 0.45) * amp * (0.25 + 0.75 * radialFalloff);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let n = u32(params.gridSize);
    if (id.x >= n || id.y >= n) {
        return;
    }
    let u = f32(id.x) / f32(n - 1u);
    let v = f32(id.y) / f32(n - 1u);
    let extent = 4.6;
    let x = (u - 0.5) * 2.0 * extent;
    let z = (v - 0.5) * 2.0 * extent;

    let t = params.time;
    let amp = params.amplitude;
    let freq = params.frequency;
    let swirl = params.swirl;

    let h = evalHeight(x, z, t, amp, freq, swirl);
    let eps = 0.04;
    let hx = evalHeight(x + eps, z, t, amp, freq, swirl);
    let hz = evalHeight(x, z + eps, t, amp, freq, swirl);

    let dx = vec3f(eps, hx - h, 0.0);
    let dz = vec3f(0.0, hz - h, eps);
    let normal = normalize(cross(dz, dx));

    let energy = clamp(h / max(amp, 0.05) * 0.5 + 0.5, 0.0, 1.0);
    let radiusNorm = clamp(length(vec2f(x, z)) / extent, 0.0, 1.0);

    let idx = id.y * n + id.x;
    vertices[idx].pos = vec4f(x, h, z, energy);
    vertices[idx].norm = vec4f(normal, radiusNorm);
}`;

const vertexSource = wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) energy: f32,
    @location(3) radiusNorm: f32,
}

@vertex fn mainVertex(input: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    let worldPos = shaderSystem.world * vec4f(input.position.xyz, 1.0);
    out.position = shaderSystem.worldViewProjection * vec4f(input.position.xyz, 1.0);
    out.worldPos = worldPos.xyz;
    out.worldNormal = normalize((shaderSystem.world * vec4f(input.normal.xyz, 0.0)).xyz);
    out.energy = input.position.w;
    out.radiusNorm = input.normal.w;
    return out;
}`;

const fragmentSource = wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) energy: f32,
    @location(3) radiusNorm: f32,
}

fn paletteColor(t: f32, mode: f32) -> vec3f {
    let cyanLow = vec3f(0.04, 0.14, 0.34);
    let cyanMid = vec3f(0.08, 0.68, 0.92);
    let cyanHigh = vec3f(0.82, 0.96, 1.0);

    let solarLow = vec3f(0.18, 0.06, 0.24);
    let solarMid = vec3f(0.92, 0.34, 0.18);
    let solarHigh = vec3f(1.0, 0.88, 0.48);

    let emeraldLow = vec3f(0.03, 0.16, 0.18);
    let emeraldMid = vec3f(0.09, 0.78, 0.58);
    let emeraldHigh = vec3f(0.84, 1.0, 0.88);

    let c0 = select(mix(cyanLow, cyanMid, t * 2.0), mix(cyanMid, cyanHigh, (t - 0.5) * 2.0), t > 0.5);
    let c1 = select(mix(solarLow, solarMid, t * 2.0), mix(solarMid, solarHigh, (t - 0.5) * 2.0), t > 0.5);
    let c2 = select(mix(emeraldLow, emeraldMid, t * 2.0), mix(emeraldMid, emeraldHigh, (t - 0.5) * 2.0), t > 0.5);

    if (mode < 0.5) {
        return c0;
    }
    if (mode < 1.5) {
        return c1;
    }
    return c2;
}

@fragment fn mainFragment(input: VertexOutput) -> @location(0) vec4f {
    let n = normalize(input.worldNormal);
    let viewDir = normalize(shaderSystem.cameraPosition - input.worldPos);
    let lightDir = normalize(vec3f(0.55, 0.85, 0.4));
    let halfDir = normalize(lightDir + viewDir);

    let ndl = max(dot(n, lightDir), 0.0);
    let spec = pow(max(dot(n, halfDir), 0.0), 42.0);
    let fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);

    let base = paletteColor(input.energy, shaderUniforms.uPalette);

    let grid = abs(fract(input.worldPos.xz * 1.4 - 0.5) - 0.5) / max(fwidth(input.worldPos.xz * 1.4), vec2f(0.001));
    let line = 1.0 - min(min(grid.x, grid.y), 1.0);
    let contour = smoothstep(0.0, 1.0, line) * 0.24;

    var color = base * (0.28 + 0.82 * ndl);
    color += vec3f(0.75, 0.9, 1.0) * spec * 0.55;
    color += base * fresnel * 0.65;
    color += vec3f(0.6, 0.9, 1.0) * contour * (1.0 - input.radiusNorm * 0.65);

    let edgeFade = 1.0 - smoothstep(0.76, 1.02, input.radiusNorm);
    color = mix(vec3f(0.02, 0.04, 0.09), color, edgeFade);

    return vec4f(color, 1.0);
}`;

function buildGridIndices(n: number): Uint16Array {
    const quads = (n - 1) * (n - 1);
    const indices = new Uint16Array(quads * 6);
    let offset = 0;
    for (let z = 0; z < n - 1; z++) {
        for (let x = 0; x < n - 1; x++) {
            const a = z * n + x;
            const b = a + 1;
            const c = a + n;
            const d = c + 1;
            indices[offset++] = a;
            indices[offset++] = c;
            indices[offset++] = b;
            indices[offset++] = b;
            indices[offset++] = c;
            indices[offset++] = d;
        }
    }
    return indices;
}

async function main(): Promise<void> {
    mountExampleMeta("compute");

    if (!("gpu" in navigator)) {
        showFallback(
            "fallback",
            "WebGPU is not available in this browser",
            "This WebGPU compute shader showcase requires a WebGPU-capable browser.",
        );
        return;
    }

    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;

    let engine;
    try {
        engine = await createEngine(canvas, {
            msaaSamples: 4,
            maxDevicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        });
    } catch (error) {
        showFallback(
            "fallback",
            "Could not initialize WebGPU adapter",
            error instanceof Error ? error.message : String(error),
        );
        return;
    }

    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.02, g: 0.04, b: 0.09, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2.6, 1.02, 10.6, { x: 0, y: 0.1, z: 0 });
    camera.lowerRadiusLimit = 5;
    camera.upperRadiusLimit = 18;
    camera.upperBetaLimit = Math.PI / 2 - 0.08;
    addToScene(scene, camera);
    const detachControls = attachControl(camera, canvas, scene);

    const vertices = createStorageBuffer(engine, VERTEX_COUNT * VERTEX_STRIDE, {
        writable: true,
        vertex: true,
        label: "compute-field-vertices",
    });

    const paramsData = new Float32Array([0, 0.95, 1.35, GRID_SIZE, 1.1, 0, 0, 0]);
    const paramsBuffer = createUniformBuffer(engine, paramsData, { label: "compute-field-params" });

    const compute = createComputeShader(engine, {
        name: "wave-field-compute",
        computeSource,
        bindings: [
            computeStorageBufferBinding("vertices", {
                group: 0,
                binding: 0,
                access: "read-write",
            }),
            computeUniformBufferBinding("params", {
                group: 0,
                binding: 1,
            }),
        ],
    });
    const bindings = createComputeBindingSet(compute, { vertices, params: paramsBuffer });
    const dispatch = createComputeDispatch(compute, bindings, {
        size: { x: Math.ceil(GRID_SIZE / 8), y: Math.ceil(GRID_SIZE / 8) },
    });
    const computeTask = createComputeTask(engine, "wave-field-compute");
    addComputeDispatch(computeTask, dispatch);
    addTaskAtStart(scene, computeTask);

    const material = createShaderMaterial({
        name: "wave-field-surface",
        vertexSource,
        fragmentSource,
        attributes: ["position", "normal"],
        uniforms: ["worldViewProjection", "world", "cameraPosition", { name: "uPalette", type: "f32" }],
        backFaceCulling: false,
    });
    setShaderAttributeFormats(material, { position: "float32x4", normal: "float32x4" });
    setShaderUniform(material, "uPalette", 0);

    const mesh = createMeshFromStorageBuffer(engine, "wave-field-mesh", {
        storage: vertices,
        indices: buildGridIndices(GRID_SIZE),
        vertexCount: VERTEX_COUNT,
        arrayStride: VERTEX_STRIDE,
        attributeOffsets: { position: 0, normal: 16 },
        boundMin: [-4.8, -2.5, -4.8],
        boundMax: [4.8, 2.5, 4.8],
    });
    mesh.material = material;
    addToScene(scene, mesh);

    await registerScene(scene);

    let amplitude = 0.95;
    let frequency = 1.35;
    let swirl = 1.1;
    let paused = prefersReducedMotion();
    let elapsed = 0;

    const ampSlider = document.getElementById("ampSlider") as HTMLInputElement;
    const freqSlider = document.getElementById("freqSlider") as HTMLInputElement;
    const swirlSlider = document.getElementById("swirlSlider") as HTMLInputElement;
    const ampOut = document.getElementById("ampOut") as HTMLOutputElement;
    const freqOut = document.getElementById("freqOut") as HTMLOutputElement;
    const swirlOut = document.getElementById("swirlOut") as HTMLOutputElement;
    const pauseBtn = document.getElementById("pauseBtn") as HTMLButtonElement;

    ampSlider.addEventListener("input", () => {
        amplitude = Number(ampSlider.value);
        ampOut.textContent = amplitude.toFixed(2);
    });
    freqSlider.addEventListener("input", () => {
        frequency = Number(freqSlider.value);
        freqOut.textContent = frequency.toFixed(2);
    });
    swirlSlider.addEventListener("input", () => {
        swirl = Number(swirlSlider.value);
        swirlOut.textContent = swirl.toFixed(2);
    });

    pauseBtn.setAttribute("aria-pressed", String(paused));
    pauseBtn.textContent = paused ? "Resume" : "Pause";
    pauseBtn.addEventListener("click", () => {
        paused = !paused;
        pauseBtn.setAttribute("aria-pressed", String(paused));
        pauseBtn.classList.toggle("active", paused);
        pauseBtn.textContent = paused ? "Resume" : "Pause";
    });

    const paletteButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-palette]"));
    for (const button of paletteButtons) {
        button.addEventListener("click", () => {
            const palette = Number(button.dataset.palette ?? "0");
            for (const b of paletteButtons) {
                const active = b === button;
                b.classList.toggle("active", active);
                b.setAttribute("aria-pressed", String(active));
            }
            setShaderUniform(material, "uPalette", palette);
        });
    }

    onBeforeRender(scene, (deltaMs) => {
        if (!paused) {
            elapsed += Math.min(deltaMs, 100) / 1000;
        }
        paramsData[0] = elapsed;
        paramsData[1] = amplitude;
        paramsData[2] = frequency;
        paramsData[3] = GRID_SIZE;
        paramsData[4] = swirl;
        updateUniformBuffer(engine, paramsBuffer, paramsData);
    });

    const unbindVisibility = bindVisibilityPause(
        () => stopEngine(engine),
        () => void startEngine(engine),
    );

    await startEngine(engine);

    const dispose = () => {
        unbindVisibility();
        detachControls();
        stopEngine(engine);
        disposeUniformBuffer(paramsBuffer);
        disposeScene(scene);
        disposeEngine(engine);
    };
    window.addEventListener("pagehide", dispose, { once: true });
}

void main();
