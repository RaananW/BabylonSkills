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
    disposeStorageBuffer,
    disposeUniformBuffer,
    onBeforeRender,
    prepareComputeTask,
    registerScene,
    setCameraLimits,
    setShaderAttributeFormats,
    setShaderUniform,
    startEngine,
    stopEngine,
    updateUniformBuffer,
} from "@babylonjs/lite";
import { bindVisibilityPause, prefersReducedMotion, showFallback } from "../shared/webgpu.js";
import { mountExampleMeta } from "../shared/meta.js";

const GRID = 96;
const VERTEX_COUNT = GRID * GRID;
const EXTENT = 12.0;
const VERTEX_STRIDE = 32; // vec4f(x, y, z, normalizedHeight) + vec4f(nx, ny, nz, 0)

const COMPUTE_WGSL = /* wgsl */ `
struct SimParams {
    time: f32,
    amplitude: f32,
    frequency: f32,
    swirl: f32,
};

struct Vertex {
    posHeight: vec4f,
    normalPad: vec4f,
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> verts: array<Vertex>;

fn sampleHeight(x: f32, z: f32, t: f32, amp: f32, freq: f32, swirl: f32) -> f32 {
    let r = sqrt(x * x + z * z) + 0.0001;
    let theta = atan2(z, x);
    let ring = sin(r * freq * 1.45 - t * 2.4) * exp(-r * 0.16);
    let spiral = cos(theta * 3.0 + r * 0.85 * swirl - t * 1.7) * exp(-r * 0.14);
    let crossWave = sin(x * freq * 0.75 + t * 1.1) * cos(z * freq * 0.75 - t * 0.9) * 0.45;
    let envelope = smoothstep(6.2, 1.4, r);
    return amp * (ring * 0.85 + spiral * 0.45 + crossWave) * envelope;
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= ${GRID}u || id.y >= ${GRID}u) {
        return;
    }
    let u = f32(id.x) / f32(${GRID - 1}u);
    let v = f32(id.y) / f32(${GRID - 1}u);
    let x = (u - 0.5) * ${EXTENT.toFixed(1)};
    let z = (v - 0.5) * ${EXTENT.toFixed(1)};

    let eps = 0.06;
    let h = sampleHeight(x, z, params.time, params.amplitude, params.frequency, params.swirl);
    let hx = sampleHeight(x + eps, z, params.time, params.amplitude, params.frequency, params.swirl);
    let hz = sampleHeight(x, z + eps, params.time, params.amplitude, params.frequency, params.swirl);

    let dhdx = (hx - h) / eps;
    let dhdz = (hz - h) / eps;
    let n = normalize(vec3f(-dhdx, 1.0, -dhdz));

    let idx = id.y * ${GRID}u + id.x;
    verts[idx].posHeight = vec4f(x, h, z, clamp(h / max(params.amplitude, 0.2) * 0.5 + 0.5, 0.0, 1.0));
    verts[idx].normalPad = vec4f(n, 0.0);
}
`;

const VERTEX_WGSL = /* wgsl */ `
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) heightNorm: f32,
};

@vertex
fn mainVertex(input: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    let localPos = input.position.xyz;
    let worldPos = (shaderSystem.world * vec4f(localPos, 1.0)).xyz;
    out.position = shaderSystem.worldViewProjection * vec4f(localPos, 1.0);
    out.worldPos = worldPos;
    out.worldNormal = normalize((shaderSystem.world * vec4f(input.normal.xyz, 0.0)).xyz);
    out.heightNorm = input.position.w;
    return out;
}
`;

const FRAGMENT_WGSL = /* wgsl */ `
struct FragmentInput {
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) heightNorm: f32,
};

fn paletteColor(t: f32, mode: f32) -> vec3f {
    if (mode < 0.5) {
        let low = vec3f(0.03, 0.09, 0.22);
        let mid = vec3f(0.06, 0.48, 0.78);
        let high = vec3f(0.62, 0.96, 1.0);
        return mix(mix(low, mid, smoothstep(0.0, 0.58, t)), high, smoothstep(0.5, 1.0, t));
    } else if (mode < 1.5) {
        let low = vec3f(0.14, 0.04, 0.14);
        let mid = vec3f(0.84, 0.24, 0.16);
        let high = vec3f(1.0, 0.88, 0.52);
        return mix(mix(low, mid, smoothstep(0.0, 0.55, t)), high, smoothstep(0.5, 1.0, t));
    } else {
        let low = vec3f(0.02, 0.12, 0.14);
        let mid = vec3f(0.06, 0.62, 0.44);
        let high = vec3f(0.74, 1.0, 0.72);
        return mix(mix(low, mid, smoothstep(0.0, 0.55, t)), high, smoothstep(0.5, 1.0, t));
    }
}

@fragment
fn mainFragment(input: FragmentInput) -> @location(0) vec4f {
    let n = normalize(input.worldNormal);
    let viewDir = normalize(shaderSystem.cameraPosition - input.worldPos);
    let keyDir = normalize(vec3f(0.55, 0.78, 0.45));
    let rimDir = normalize(vec3f(-0.65, 0.35, -0.6));

    let diff = max(dot(n, keyDir), 0.0);
    let fill = max(dot(n, rimDir), 0.0) * 0.35;
    let halfVec = normalize(keyDir + viewDir);
    let spec = pow(max(dot(n, halfVec), 0.0), 48.0);
    let fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);

    let base = paletteColor(input.heightNorm, shaderUniforms.palette);

    let gx = abs(fract(input.worldPos.x * 0.8 + 0.5) - 0.5) / max(fwidth(input.worldPos.x * 0.8), 0.001);
    let gz = abs(fract(input.worldPos.z * 0.8 + 0.5) - 0.5) / max(fwidth(input.worldPos.z * 0.8), 0.001);
    let gridLine = 1.0 - clamp(min(gx, gz), 0.0, 1.0);

    let r = length(input.worldPos.xz);
    let edgeFade = smoothstep(6.2, 3.8, r);

    var color = base * (0.24 + diff * 0.88 + fill) + vec3f(0.9, 0.97, 1.0) * spec * 0.55;
    color += base * fresnel * 0.65;
    color += vec3f(0.55, 0.85, 1.0) * gridLine * 0.14 * edgeFade;
    color *= mix(0.18, 1.0, edgeFade);

    return vec4f(color, 1.0);
}
`;

function buildGridIndices(grid: number): Uint32Array {
    const quadCount = (grid - 1) * (grid - 1);
    const indices = new Uint32Array(quadCount * 6);
    let ptr = 0;
    for (let z = 0; z < grid - 1; z++) {
        for (let x = 0; x < grid - 1; x++) {
            const i0 = z * grid + x;
            const i1 = i0 + 1;
            const i2 = i0 + grid;
            const i3 = i2 + 1;
            indices[ptr++] = i0;
            indices[ptr++] = i2;
            indices[ptr++] = i1;
            indices[ptr++] = i1;
            indices[ptr++] = i2;
            indices[ptr++] = i3;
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
            "This visualization synthesizes mesh vertices inside a WebGPU compute shader. Open it in a recent Chrome, Edge, or Safari with WebGPU enabled.",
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
    scene.clearColor = { r: 0.025, g: 0.04, b: 0.085, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 3.2, 1.02, 13.5, { x: 0, y: 0, z: 0 });
    camera.fov = 0.68;
    addToScene(scene, camera);

    const detachControls = attachControl(camera, canvas, scene);
    const clearLimits = setCameraLimits(
        camera,
        {
            lowerBetaLimit: 0.2,
            upperBetaLimit: Math.PI / 2 - 0.08,
            lowerRadiusLimit: 5.5,
            upperRadiusLimit: 24,
        },
        scene,
    );

    const paramsData = new Float32Array([0, 0.95, 1.35, 1.1]);
    const simUniforms = createUniformBuffer(engine, paramsData, { label: "wave-sim-params" });
    const vertexStorage = createStorageBuffer(engine, VERTEX_COUNT * VERTEX_STRIDE, {
        writable: true,
        vertex: true,
        label: "wave-field-vertices",
    });

    const computeShader = createComputeShader(engine, {
        name: "wave-field-compute",
        computeSource: COMPUTE_WGSL,
        bindings: [
            computeUniformBufferBinding("params", { group: 0, binding: 0 }),
            computeStorageBufferBinding("verts", { group: 0, binding: 1, access: "read-write" }),
        ],
    });
    const bindingSet = createComputeBindingSet(computeShader, {
        params: simUniforms,
        verts: vertexStorage,
    });
    const dispatch = createComputeDispatch(computeShader, bindingSet, {
        size: { x: Math.ceil(GRID / 8), y: Math.ceil(GRID / 8), z: 1 },
    });
    const computeTask = createComputeTask(engine, "wave-field-sim");
    addComputeDispatch(computeTask, dispatch);
    addTaskAtStart(scene, computeTask);

    const waveMesh = createMeshFromStorageBuffer(engine, "wave-field", {
        storage: vertexStorage,
        vertexCount: VERTEX_COUNT,
        arrayStride: VERTEX_STRIDE,
        indices: buildGridIndices(GRID),
        attributeOffsets: { position: 0, normal: 16 },
        boundMin: [-EXTENT / 2, -2.5, -EXTENT / 2],
        boundMax: [EXTENT / 2, 2.5, EXTENT / 2],
    });

    const material = createShaderMaterial({
        vertexSource: VERTEX_WGSL,
        fragmentSource: FRAGMENT_WGSL,
        attributes: ["position", "normal"],
        uniforms: ["world", "worldViewProjection", "cameraPosition", { name: "palette", type: "f32" }],
        backFaceCulling: false,
    });
    setShaderAttributeFormats(material, { position: "float32x4", normal: "float32x4" });
    setShaderUniform(material, "palette", 0);
    waveMesh.material = material;
    addToScene(scene, waveMesh);

    await prepareComputeTask(computeTask);
    await registerScene(scene);

    let simTime = 0;
    let paused = prefersReducedMotion();

    const ampInput = document.getElementById("amp") as HTMLInputElement;
    const freqInput = document.getElementById("freq") as HTMLInputElement;
    const swirlInput = document.getElementById("swirl") as HTMLInputElement;
    const ampOut = document.getElementById("ampOut") as HTMLOutputElement;
    const freqOut = document.getElementById("freqOut") as HTMLOutputElement;
    const swirlOut = document.getElementById("swirlOut") as HTMLOutputElement;
    const pauseBtn = document.getElementById("pauseBtn") as HTMLButtonElement;

    const syncSliders = () => {
        paramsData[1] = Number(ampInput.value);
        paramsData[2] = Number(freqInput.value);
        paramsData[3] = Number(swirlInput.value);
        ampOut.textContent = paramsData[1].toFixed(2);
        freqOut.textContent = paramsData[2].toFixed(2);
        swirlOut.textContent = paramsData[3].toFixed(2);
    };
    ampInput.addEventListener("input", syncSliders);
    freqInput.addEventListener("input", syncSliders);
    swirlInput.addEventListener("input", syncSliders);
    syncSliders();

    pauseBtn.setAttribute("aria-pressed", String(paused));
    pauseBtn.textContent = paused ? "Resume" : "Pause";
    pauseBtn.addEventListener("click", () => {
        paused = !paused;
        pauseBtn.classList.toggle("active", paused);
        pauseBtn.setAttribute("aria-pressed", String(paused));
        pauseBtn.textContent = paused ? "Resume" : "Pause";
    });

    const paletteBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-palette]"));
    for (const btn of paletteBtns) {
        btn.addEventListener("click", () => {
            const palette = Number(btn.dataset.palette ?? "0");
            setShaderUniform(material, "palette", palette);
            for (const b of paletteBtns) {
                const active = b === btn;
                b.classList.toggle("active", active);
                b.setAttribute("aria-pressed", String(active));
            }
        });
    }

    onBeforeRender(scene, (deltaMs) => {
        const dt = Math.min(deltaMs, 100) / 1000;
        if (!paused) {
            simTime += dt;
            camera.alpha += dt * 0.12;
        }
        paramsData[0] = simTime;
        updateUniformBuffer(engine, simUniforms, paramsData);
    });

    const unbindVisibility = bindVisibilityPause(
        () => stopEngine(engine),
        () => void startEngine(engine),
    );

    await startEngine(engine);

    const dispose = () => {
        unbindVisibility();
        clearLimits();
        detachControls();
        stopEngine(engine);
        disposeScene(scene);
        disposeStorageBuffer(vertexStorage);
        disposeUniformBuffer(simUniforms);
        disposeEngine(engine);
    };
    window.addEventListener("pagehide", dispose, { once: true });
}

void main();
