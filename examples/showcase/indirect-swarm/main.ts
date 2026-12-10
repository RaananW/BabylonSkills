import {
    addComputeDispatch,
    addRenderDraw,
    addTask,
    addToScene,
    attachControl,
    computeStorageBufferBinding,
    computeUniformBufferBinding,
    createArcRotateCamera,
    createBloomPostProcessTask,
    createComputeBindingSet,
    createComputeDispatch,
    createComputeShader,
    createComputeTask,
    createCustomPostProcessTask,
    createEngine,
    createRenderBindingSet,
    createRenderDraw,
    createRenderDrawTask,
    createRenderShader,
    createRenderTarget,
    createRenderTask,
    createSceneContext,
    createShaderMaterial,
    createSphere,
    createStorageBuffer,
    createTorus,
    createUniformBuffer,
    disposeComputeBindingSet,
    disposeComputeShader,
    disposeEngine,
    disposeRenderBindingSet,
    disposeRenderShader,
    disposeRenderTarget,
    disposeScene,
    disposeStorageBuffer,
    disposeUniformBuffer,
    getCameraPosition,
    getViewProjectionMatrix,
    onBeforeRender,
    onEngineDeviceLost,
    prepareComputeTask,
    prepareRenderShader,
    readStorageBufferAfterFrame,
    registerScene,
    setCameraLimits,
    setRenderDrawIndirect,
    setShaderUniform,
    startEngine,
    stopEngine,
    updateUniformBuffer,
    type EngineContext,
} from "@babylonjs/lite";
import { bindVisibilityPause, prefersReducedMotion, showFallback } from "../shared/webgpu.js";
import { mountExampleMeta } from "../shared/meta.js";

const PARTICLE_COUNT = 16384;
const WORKGROUP_SIZE = 256;
const PARTICLE_STRIDE = 32; // vec4f posAge + vec4f velLifetime
const SPARK_STRIDE = 32; // vec4f posHeat + vec4f velGate
const CORE_RADIUS = 1.0;
const MAX_ORBIT_RADIUS = 6.2;
const STREAK_VERTICES = 6;
const PALETTE_NAMES = ["Ion Storm", "Solar Corona", "Void Nebula"];

const RESET_ARGS_WGSL = /* wgsl */ `
struct DrawArgs {
    vertexCount: u32,
    instanceCount: u32,
    firstVertex: u32,
    firstInstance: u32,
};

@group(0) @binding(0) var<storage, read_write> drawArgs: DrawArgs;

@compute @workgroup_size(1)
fn main() {
    drawArgs = DrawArgs(${STREAK_VERTICES}u, 0u, 0u, 0u);
}
`;

// Simulates every spark, culls it against the gate sphere, and stream-compacts survivors.
// Each workgroup reserves one contiguous range with a single global atomicAdd on the
// indirect instanceCount, so the draw arguments are the compaction counter.
const SIMULATE_WGSL = /* wgsl */ `
struct SimParams {
    time: f32,
    dt: f32,
    gateRadius: f32,
    swirl: f32,
    turbulence: f32,
    coreRadius: f32,
    frame: f32,
    maxRadius: f32,
};

struct Particle {
    posAge: vec4f,
    velLifetime: vec4f,
};

struct Spark {
    posHeat: vec4f,
    velGate: vec4f,
};

struct DrawArgs {
    vertexCount: u32,
    instanceCount: atomic<u32>,
    firstVertex: u32,
    firstInstance: u32,
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> visibleSparks: array<Spark>;
@group(0) @binding(3) var<storage, read_write> drawArgs: DrawArgs;

var<workgroup> wgCount: atomic<u32>;
var<workgroup> wgBase: u32;

fn pcg(v: u32) -> u32 {
    let state = v * 747796405u + 2891336453u;
    let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

fn rand01(seed: ptr<function, u32>) -> f32 {
    *seed = pcg(*seed);
    return f32(*seed) / 4294967295.0;
}

fn laneOf(index: u32) -> f32 {
    return f32(pcg(index * 1664525u + 1013904223u) & 0xffffu) / 65535.0;
}

fn preferredRadius(lane: f32) -> f32 {
    return mix(params.coreRadius + 0.45, params.maxRadius, pow(lane, 0.85));
}

// The first spawn (zero-initialized buffer) starts mid-life so the reactor is lit on frame one.
fn spawn(index: u32, warmStart: bool) -> Particle {
    var seed = pcg(index * 9781u + u32(params.frame) * 6271u + 17u);
    let lane = laneOf(index);
    let angle = rand01(&seed) * 6.2831853;
    let radius = preferredRadius(lane) + (rand01(&seed) - 0.5) * 0.35;
    let height = (rand01(&seed) - 0.5) * (0.25 + lane * 1.1);
    let pos = vec3f(cos(angle) * radius, height, sin(angle) * radius);
    let tangent = vec3f(-sin(angle), 0.0, cos(angle));
    let vel = tangent * (params.swirl * 3.2 / sqrt(radius));
    let lifetime = mix(2.5, 7.0, rand01(&seed));
    let age = select(0.0, rand01(&seed) * lifetime * 0.7 + 0.5, warmStart);
    return Particle(vec4f(pos, age), vec4f(vel, lifetime));
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) lid: u32) {
    if (lid == 0u) {
        atomicStore(&wgCount, 0u);
    }
    workgroupBarrier();

    let index = gid.x;
    var survives = false;
    var spark = Spark(vec4f(0.0), vec4f(0.0));

    if (index < ${PARTICLE_COUNT}u) {
        var p = particles[index];
        if (p.velLifetime.w <= 0.0 || p.posAge.w >= p.velLifetime.w) {
            p = spawn(index, p.velLifetime.w <= 0.0);
        }

        let dt = params.dt;
        let t = params.time;
        let lane = laneOf(index);
        var pos = p.posAge.xyz;
        var vel = p.velLifetime.xyz;

        let r = max(length(pos.xz), 0.05);
        let radial = vec3f(pos.x / r, 0.0, pos.z / r);
        let tangent = vec3f(-radial.z, 0.0, radial.x);

        let wave = vec3f(
            sin(pos.y * 2.3 + pos.z * 1.1 + t * 1.3),
            sin(pos.z * 1.9 + pos.x * 1.7 - t * 1.1),
            sin(pos.x * 2.1 + pos.y * 1.5 + t * 0.9),
        );
        let curl = vec3f(wave.y - wave.z, wave.z - wave.x, wave.x - wave.y);

        var desired = tangent * (params.swirl * 3.2 / sqrt(r));
        desired += radial * (preferredRadius(lane) - r) * 0.9;
        desired.y += -pos.y * 1.4 + sin(t * 0.7 + lane * 12.0) * 0.25;
        desired += curl * (params.turbulence * 1.3);

        vel = mix(vel, desired, 1.0 - exp(-dt * 2.4));
        pos += vel * dt;

        let shell = params.coreRadius + 0.12;
        let centerDist = length(pos);
        if (centerDist < shell) {
            pos = pos / max(centerDist, 0.0001) * shell;
        }

        let age = p.posAge.w + dt;
        let lifetime = p.velLifetime.w;
        particles[index] = Particle(vec4f(pos, age), vec4f(vel, lifetime));

        let heat = smoothstep(0.0, 0.5, age) * (1.0 - smoothstep(lifetime - 0.8, lifetime, age));
        let dist = length(pos);
        survives = dist <= params.gateRadius;
        let gateGlow = smoothstep(params.gateRadius - 0.7, params.gateRadius, dist);
        spark = Spark(vec4f(pos, heat), vec4f(vel, gateGlow));
    }

    var localSlot = 0u;
    if (survives) {
        localSlot = atomicAdd(&wgCount, 1u);
    }
    workgroupBarrier();

    if (lid == 0u) {
        wgBase = atomicAdd(&drawArgs.instanceCount, atomicLoad(&wgCount));
    }
    workgroupBarrier();

    if (survives) {
        visibleSparks[wgBase + localSlot] = spark;
    }
}
`;

// Camera-facing, velocity-stretched streak quads read straight from the compacted buffer.
const STREAK_WGSL = /* wgsl */ `
struct StreakUniforms {
    viewProjection: mat4x4f,
    cameraPosition: vec4f,
    style: vec4f,
};

struct Spark {
    posHeat: vec4f,
    velGate: vec4f,
};

@group(0) @binding(0) var<uniform> streak: StreakUniforms;
@group(0) @binding(1) var<storage, read> sparks: array<Spark>;

struct StreakVaryings {
    @builtin(position) position: vec4f,
    @location(0) local: vec2f,
    @location(1) color: vec3f,
};

fn plasmaPalette(t: f32, mode: f32) -> vec3f {
    if (mode < 0.5) {
        return mix(mix(vec3f(0.05, 0.25, 1.0), vec3f(0.1, 0.85, 1.0), smoothstep(0.0, 0.6, t)), vec3f(0.85, 0.97, 1.0), smoothstep(0.6, 1.0, t));
    } else if (mode < 1.5) {
        return mix(mix(vec3f(0.9, 0.08, 0.02), vec3f(1.0, 0.45, 0.06), smoothstep(0.0, 0.6, t)), vec3f(1.0, 0.92, 0.6), smoothstep(0.6, 1.0, t));
    }
    return mix(mix(vec3f(0.42, 0.06, 1.0), vec3f(1.0, 0.18, 0.78), smoothstep(0.0, 0.6, t)), vec3f(1.0, 0.82, 0.98), smoothstep(0.6, 1.0, t));
}

@vertex
fn vsMain(@builtin(vertex_index) vertexIndex: u32, @builtin(instance_index) instanceIndex: u32) -> StreakVaryings {
    var corners = array<vec2f, 6>(
        vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
        vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
    );
    let corner = corners[vertexIndex];
    let spark = sparks[instanceIndex];
    let center = spark.posHeat.xyz;
    let heat = spark.posHeat.w;
    let velocity = spark.velGate.xyz;
    let gateGlow = spark.velGate.w;

    let toCamera = normalize(streak.cameraPosition.xyz - center);
    let projected = velocity - dot(velocity, toCamera) * toCamera;
    let speed = length(projected);
    var dir = normalize(cross(toCamera, vec3f(0.0, 1.0, 0.001)));
    if (speed > 0.0001) {
        dir = projected / speed;
    }
    let side = normalize(cross(dir, toCamera));

    let width = streak.style.w * (0.55 + 0.45 * heat);
    let tail = width + speed * streak.style.y;
    let along = select(-tail, width, corner.x > 0.0);
    let world = center + dir * along + side * (corner.y * width);

    var out: StreakVaryings;
    out.position = streak.viewProjection * vec4f(world, 1.0);
    out.local = corner;
    let tone = clamp(speed * 0.16 + gateGlow * 0.55, 0.0, 1.0);
    let base = plasmaPalette(tone, streak.style.x);
    let hot = mix(base, vec3f(1.0, 0.95, 0.9), gateGlow * 0.6);
    out.color = hot * streak.style.z * heat * (1.0 + gateGlow * 1.5);
    return out;
}

@fragment
fn fsMain(input: StreakVaryings) -> @location(0) vec4f {
    let across = 1.0 - input.local.y * input.local.y;
    let profile = across * across * across;
    let headward = input.local.x * 0.5 + 0.5;
    let intensity = profile * headward * headward;
    return vec4f(input.color * intensity, intensity);
}
`;

const CORE_VERTEX_WGSL = /* wgsl */ `
struct CoreVaryings {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) localPos: vec3f,
};

@vertex
fn mainVertex(input: VertexInput) -> CoreVaryings {
    var out: CoreVaryings;
    out.position = shaderSystem.worldViewProjection * vec4f(input.position, 1.0);
    out.worldPos = (shaderSystem.world * vec4f(input.position, 1.0)).xyz;
    out.worldNormal = normalize((shaderSystem.world * vec4f(input.normal, 0.0)).xyz);
    out.localPos = input.position;
    return out;
}
`;

const CORE_FRAGMENT_WGSL = /* wgsl */ `
struct CoreVaryings {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) localPos: vec3f,
};

fn coreGlow(mode: f32) -> vec3f {
    if (mode < 0.5) {
        return vec3f(0.15, 0.7, 1.0);
    } else if (mode < 1.5) {
        return vec3f(1.0, 0.38, 0.06);
    }
    return vec3f(0.85, 0.2, 1.0);
}

@fragment
fn mainFragment(input: CoreVaryings) -> @location(0) vec4f {
    let n = normalize(input.worldNormal);
    let viewDir = normalize(shaderSystem.cameraPosition - input.worldPos);
    let t = shaderUniforms.time;
    let p = input.localPos * 3.2;

    let warp = vec3f(sin(p.y * 1.7 + t * 0.4), sin(p.z * 1.9 - t * 0.3), sin(p.x * 1.5 + t * 0.5));
    let q = p + warp * 0.6;
    let cells = abs(sin(q.x * 2.1) * sin(q.y * 2.3 + 1.3) * sin(q.z * 1.9 + 0.7));
    let fissure = 1.0 - smoothstep(0.0, 0.07, cells);
    let pulse = 0.65 + 0.35 * sin(t * 2.2 + q.y * 1.4);

    let keyDir = normalize(vec3f(0.5, 0.8, -0.35));
    let halfVec = normalize(keyDir + viewDir);
    let spec = pow(max(dot(n, halfVec), 0.0), 96.0);
    let fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 4.0);
    let glow = coreGlow(shaderUniforms.palette);

    var color = vec3f(0.012, 0.012, 0.018) * (0.4 + 0.6 * max(dot(n, keyDir), 0.0));
    color += vec3f(0.9, 0.92, 1.0) * spec * 1.6;
    color += glow * fresnel * 1.4;
    color += glow * fissure * pulse * 4.0;
    return vec4f(color, 1.0);
}
`;

// The ring meshes are unit tori; the vertex shader re-radiuses them to the live gate radius.
const RING_VERTEX_WGSL = /* wgsl */ `
struct RingVaryings {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) ringCoord: vec2f,
};

@vertex
fn mainVertex(input: VertexInput) -> RingVaryings {
    let radial = normalize(input.position.xz + vec2f(0.00001, 0.0));
    let tube = input.position - vec3f(radial.x, 0.0, radial.y);
    let local = vec3f(radial.x, 0.0, radial.y) * shaderUniforms.gateRadius + tube;
    let world = shaderSystem.world * vec4f(local, 1.0);

    var out: RingVaryings;
    out.position = shaderSystem.viewProjection * world;
    out.worldPos = world.xyz;
    out.worldNormal = normalize((shaderSystem.world * vec4f(input.normal, 0.0)).xyz);
    out.ringCoord = vec2f(atan2(radial.y, radial.x) / 6.2831853 + 0.5, tube.y);
    return out;
}
`;

const RING_FRAGMENT_WGSL = /* wgsl */ `
struct RingVaryings {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec3f,
    @location(1) worldNormal: vec3f,
    @location(2) ringCoord: vec2f,
};

fn ringGlow(mode: f32) -> vec3f {
    if (mode < 0.5) {
        return vec3f(0.2, 0.75, 1.0);
    } else if (mode < 1.5) {
        return vec3f(1.0, 0.5, 0.12);
    }
    return vec3f(0.9, 0.3, 1.0);
}

@fragment
fn mainFragment(input: RingVaryings) -> @location(0) vec4f {
    let n = normalize(input.worldNormal);
    let viewDir = normalize(shaderSystem.cameraPosition - input.worldPos);
    let keyDir = normalize(vec3f(0.5, 0.8, -0.35));
    let halfVec = normalize(keyDir + viewDir);
    let diffuse = max(dot(n, keyDir), 0.0);
    let spec = pow(max(dot(n, halfVec), 0.0), 64.0);
    let fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);

    let segments = fract(input.ringCoord.x * 36.0 - shaderUniforms.time * 0.8);
    let dash = smoothstep(0.0, 0.08, segments) * (1.0 - smoothstep(0.55, 0.63, segments));
    let band = 1.0 - smoothstep(0.012, 0.03, abs(input.ringCoord.y));
    let glow = ringGlow(shaderUniforms.palette);

    var color = vec3f(0.05, 0.055, 0.065) * (0.25 + diffuse * 0.9);
    color += vec3f(0.85, 0.9, 1.0) * spec * 0.9;
    color += glow * fresnel * 0.35;
    color += glow * band * (0.6 + dash * 3.2);
    return vec4f(color, 1.0);
}
`;

const TONEMAP_UNIFORM_WGSL = /* wgsl */ `
struct GradeParams { exposure: f32, vignette: f32, p0: f32, p1: f32 }
@group(0) @binding(2) var<uniform> grade: GradeParams;
`;

// The scene and streaks accumulate in linear HDR; map to display range and encode gamma here.
const TONEMAP_FRAGMENT_WGSL = /* wgsl */ `
fn acesFilm(x: vec3f) -> vec3f {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

fn applyPostProcess(color: vec4f, uv: vec2f) -> vec4f {
    let mapped = acesFilm(color.rgb * grade.exposure);
    let p = uv * 2.0 - vec2f(1.0);
    let vignette = 1.0 - grade.vignette * smoothstep(0.35, 1.6, dot(p, p));
    return vec4f(pow(mapped * vignette, vec3f(1.0 / 2.2)), 1.0);
}
`;

function byId<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing #${id}`);
    return el as T;
}

async function main(): Promise<void> {
    mountExampleMeta("indirect-swarm");

    if (!("gpu" in navigator)) {
        showFallback(
            "fallback",
            "WebGPU is not available in this browser",
            "The reactor simulates, culls and compacts 16,384 sparks in WebGPU compute and draws them with an indirect draw. Open it in a recent Chrome, Edge or Safari with WebGPU enabled.",
        );
        return;
    }

    const canvas = byId<HTMLCanvasElement>("renderCanvas");

    let engine: EngineContext;
    try {
        engine = await createEngine(canvas, {
            msaaSamples: 1,
            maxDevicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        });
    } catch (error) {
        showFallback(
            "fallback",
            "Could not initialize WebGPU",
            error instanceof Error ? error.message : String(error),
        );
        return;
    }

    let disposed = false;
    const stopDeviceLost = onEngineDeviceLost(engine, (info) => {
        if (disposed || info.reason === "destroyed") return;
        showFallback(
            "fallback",
            "The GPU device was lost",
            "The spark buffers live only on the GPU and can't be restored. Reload the page to restart the reactor.",
        );
    });

    const scene = createSceneContext(engine, { defaultRenderTask: false });
    scene.clearColor = { r: 0.006, g: 0.008, b: 0.018, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 3, 1.18, 14.5, { x: 0, y: 0, z: 0 });
    camera.fov = 0.72;
    addToScene(scene, camera);
    const detachControls = attachControl(camera, canvas, scene);
    const clearLimits = setCameraLimits(
        camera,
        { lowerBetaLimit: 0.25, upperBetaLimit: Math.PI - 0.25, lowerRadiusLimit: 7, upperRadiusLimit: 28 },
        scene,
    );

    // --- GPU buffers -------------------------------------------------------------------------
    const simData = new Float32Array([0, 0, 4.2, 1.0, 0.6, CORE_RADIUS, 0, MAX_ORBIT_RADIUS]);
    const simUniforms = createUniformBuffer(engine, simData, { label: "swarm-sim-params" });
    const particles = createStorageBuffer(engine, PARTICLE_COUNT * PARTICLE_STRIDE, {
        writable: true,
        label: "swarm-particles",
    });
    const visibleSparks = createStorageBuffer(engine, PARTICLE_COUNT * SPARK_STRIDE, {
        writable: true,
        label: "swarm-visible-sparks",
    });
    const drawArgs = createStorageBuffer(engine, 16, { writable: true, indirect: true, label: "swarm-draw-args" });

    // --- Compute: reset indirect args, then simulate + cull + compact -------------------------
    const resetShader = createComputeShader(engine, {
        name: "swarm-reset-args",
        computeSource: RESET_ARGS_WGSL,
        bindings: [computeStorageBufferBinding("drawArgs", { group: 0, binding: 0, access: "read-write" })],
    });
    const resetBindings = createComputeBindingSet(resetShader, { drawArgs });

    const simShader = createComputeShader(engine, {
        name: "swarm-simulate-compact",
        computeSource: SIMULATE_WGSL,
        bindings: [
            computeUniformBufferBinding("params", { group: 0, binding: 0 }),
            computeStorageBufferBinding("particles", { group: 0, binding: 1, access: "read-write" }),
            computeStorageBufferBinding("visibleSparks", { group: 0, binding: 2, access: "read-write" }),
            computeStorageBufferBinding("drawArgs", { group: 0, binding: 3, access: "read-write" }),
        ],
    });
    const simBindings = createComputeBindingSet(simShader, {
        params: simUniforms,
        particles,
        visibleSparks,
        drawArgs,
    });

    const computeTask = createComputeTask(engine, "swarm-compute");
    addComputeDispatch(computeTask, createComputeDispatch(resetShader, resetBindings, { size: { x: 1 } }));
    addComputeDispatch(
        computeTask,
        createComputeDispatch(simShader, simBindings, { size: { x: PARTICLE_COUNT / WORKGROUP_SIZE } }),
    );

    // --- Scene geometry: obsidian core + two containment rings ---------------------------------
    const coreMaterial = createShaderMaterial({
        name: "obsidian-core",
        vertexSource: CORE_VERTEX_WGSL,
        fragmentSource: CORE_FRAGMENT_WGSL,
        attributes: ["position", "normal"],
        uniforms: [
            "world",
            "worldViewProjection",
            "cameraPosition",
            { name: "time", type: "f32" },
            { name: "palette", type: "f32" },
        ],
    });
    const core = createSphere(engine, { diameter: CORE_RADIUS * 2, segments: 64 });
    core.material = coreMaterial;
    addToScene(scene, core);

    const ringMaterial = createShaderMaterial({
        name: "containment-ring",
        vertexSource: RING_VERTEX_WGSL,
        fragmentSource: RING_FRAGMENT_WGSL,
        attributes: ["position", "normal"],
        uniforms: [
            "world",
            "viewProjection",
            "cameraPosition",
            { name: "time", type: "f32" },
            { name: "palette", type: "f32" },
            { name: "gateRadius", type: "f32" },
        ],
    });
    const ringOuter = createTorus(engine, { diameter: 2, thickness: 0.07, tessellation: 160 });
    const ringInner = createTorus(engine, { diameter: 2, thickness: 0.05, tessellation: 160 });
    ringOuter.material = ringMaterial;
    ringInner.material = ringMaterial;
    ringInner.rotation.set(Math.PI / 2.6, 0, 0.35);
    addToScene(scene, ringOuter);
    addToScene(scene, ringInner);

    // --- Frame graph: compute → scene (HDR) → indirect streaks → bloom → tonemap -------------
    const sceneColor = createRenderTarget({
        lbl: "swarm-scene-hdr",
        format: "rgba16float",
        dFormat: "depth24plus-stencil8",
        samples: 1,
        size: engine,
    });
    const bloomOut = createRenderTarget({ lbl: "swarm-bloom-hdr", format: "rgba16float", samples: 1, size: engine });

    const sceneTask = createRenderTask(
        { name: "swarm-scene", rt: sceneColor, clrColor: scene.clearColor, clr: true },
        engine,
        scene,
    );

    const streakData = new Float32Array(24);
    const streakUniforms = createUniformBuffer(engine, streakData, { label: "swarm-streak-uniforms" });
    const streakShader = createRenderShader(engine, {
        name: "swarm-streaks",
        renderSource: STREAK_WGSL,
        vertexEntryPoint: "vsMain",
        fragmentEntryPoint: "fsMain",
        bindings: [
            computeUniformBufferBinding("streak", { group: 0, binding: 0 }),
            computeStorageBufferBinding("sparks", { group: 0, binding: 1, access: "read" }),
        ],
        primitive: { topology: "triangle-list", cullMode: "none" },
        target: {
            blend: {
                color: { srcFactor: "one", dstFactor: "one", operation: "add" },
                alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
            },
        },
        // Depth-test against the core and rings, but never occlude other sparks.
        depth: { depthWriteEnabled: false },
    });
    const streakBindings = createRenderBindingSet(streakShader, { streak: streakUniforms, sparks: visibleSparks });
    const streakDraw = createRenderDraw(streakShader, streakBindings, { vertexCount: STREAK_VERTICES });
    setRenderDrawIndirect(streakDraw, drawArgs);
    // clear: false loads the scene's color and depth, so streaks composite over the 3D core.
    const streakTask = createRenderDrawTask(engine, { name: "swarm-indirect-streaks", target: sceneColor, clear: false });
    addRenderDraw(streakTask, streakDraw);

    const bloom = createBloomPostProcessTask(
        {
            name: "swarm-bloom",
            sourceTexture: sceneColor,
            targetTexture: bloomOut,
            threshold: 0.85,
            weight: 0.7,
            kernel: 64,
        },
        engine,
        scene,
    );

    let exposure = 1.0;
    const tonemap = createCustomPostProcessTask(
        {
            name: "swarm-tonemap",
            sourceTexture: bloomOut,
            targetTexture: engine.scRT,
            uniformWGSL: TONEMAP_UNIFORM_WGSL,
            uniformByteLength: 16,
            writeUniforms(data) {
                data[0] = exposure;
                data[1] = 0.55;
            },
            fragmentWGSL: TONEMAP_FRAGMENT_WGSL,
        },
        engine,
        scene,
    );

    addTask(scene, computeTask);
    addTask(scene, sceneTask);
    addTask(scene, streakTask);
    addTask(scene, bloom);
    addTask(scene, tonemap);

    try {
        await prepareComputeTask(computeTask);
        await prepareRenderShader(streakShader, sceneColor);
        await registerScene(scene);
    } catch (error) {
        showFallback(
            "fallback",
            "Could not build the reactor pipelines",
            error instanceof Error ? error.message : String(error),
        );
        return;
    }

    // --- UI --------------------------------------------------------------------------------
    const gateInput = byId<HTMLInputElement>("gate");
    const swirlInput = byId<HTMLInputElement>("swirl");
    const turbInput = byId<HTMLInputElement>("turb");
    const gateOut = byId<HTMLOutputElement>("gateOut");
    const swirlOut = byId<HTMLOutputElement>("swirlOut");
    const turbOut = byId<HTMLOutputElement>("turbOut");
    const drawnOut = byId<HTMLOutputElement>("drawnOut");
    const culledOut = byId<HTMLOutputElement>("culledOut");
    const callsOut = byId<HTMLOutputElement>("callsOut");
    const drawnBar = byId<HTMLDivElement>("drawnBar");
    const pauseBtn = byId<HTMLButtonElement>("pauseBtn");

    let palette = 0;
    let paused = prefersReducedMotion();
    let simTime = 0;
    let frame = 0;

    const syncSliders = () => {
        simData[2] = Number(gateInput.value);
        simData[3] = Number(swirlInput.value);
        simData[4] = Number(turbInput.value);
        gateOut.textContent = simData[2].toFixed(2);
        swirlOut.textContent = simData[3].toFixed(2);
        turbOut.textContent = simData[4].toFixed(2);
        setShaderUniform(ringMaterial, "gateRadius", simData[2]);
    };
    for (const input of [gateInput, swirlInput, turbInput]) input.addEventListener("input", syncSliders);
    syncSliders();

    const applyPalette = (value: number) => {
        palette = value;
        setShaderUniform(coreMaterial, "palette", value);
        setShaderUniform(ringMaterial, "palette", value);
    };
    applyPalette(0);
    const paletteBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-palette]"));
    for (const btn of paletteBtns) {
        btn.addEventListener("click", () => {
            applyPalette(Number(btn.dataset.palette ?? "0"));
            for (const b of paletteBtns) {
                const active = b === btn;
                b.classList.toggle("active", active);
                b.setAttribute("aria-pressed", String(active));
            }
            canvas.setAttribute(
                "aria-label",
                `GPU-driven plasma reactor using the ${PALETTE_NAMES[palette]} palette`,
            );
        });
    }

    const syncPause = () => {
        pauseBtn.classList.toggle("active", paused);
        pauseBtn.setAttribute("aria-pressed", String(paused));
        pauseBtn.textContent = paused ? "Resume" : "Pause";
    };
    pauseBtn.addEventListener("click", () => {
        paused = !paused;
        syncPause();
    });
    syncPause();

    // --- Per-frame CPU work: only uniforms; all particle work stays on the GPU ----------------
    onBeforeRender(scene, (deltaMs) => {
        const dt = paused ? 0 : Math.min(deltaMs, 50) / 1000;
        simTime += dt;
        frame += 1;
        if (!paused) camera.alpha += dt * 0.08;

        simData[0] = simTime;
        simData[1] = dt;
        simData[6] = frame % 16777216;
        updateUniformBuffer(engine, simUniforms, simData);

        ringOuter.rotation.set(0.32 * Math.sin(simTime * 0.21), simTime * 0.35, 0.18);
        ringInner.rotation.set(Math.PI / 2.6 + 0.2 * Math.sin(simTime * 0.17), -simTime * 0.5, 0.35);
        setShaderUniform(coreMaterial, "time", simTime);
        setShaderUniform(ringMaterial, "time", simTime);

        const aspect = canvas.width / Math.max(canvas.height, 1);
        const viewProjection = getViewProjectionMatrix(camera, aspect);
        for (let i = 0; i < 16; i++) streakData[i] = viewProjection[i];
        const eye = getCameraPosition(camera);
        streakData[16] = eye.x;
        streakData[17] = eye.y;
        streakData[18] = eye.z;
        streakData[19] = simTime;
        streakData[20] = palette;
        streakData[21] = 0.085; // streak length per unit of speed
        streakData[22] = 1.5; // HDR brightness
        streakData[23] = 0.022; // half width
        updateUniformBuffer(engine, streakUniforms, streakData);
    });

    // Read back the GPU-written instanceCount a few times per second for the HUD.
    let readPending = false;
    const readout = window.setInterval(() => {
        if (readPending || disposed) return;
        readPending = true;
        readStorageBufferAfterFrame(drawArgs, 0, 16)
            .then((bytes) => {
                if (disposed) return;
                const drawn = new Uint32Array(bytes)[1];
                drawnOut.textContent = drawn.toLocaleString();
                culledOut.textContent = (PARTICLE_COUNT - drawn).toLocaleString();
                callsOut.textContent = String(engine.drawCallCount);
                drawnBar.style.width = `${((drawn / PARTICLE_COUNT) * 100).toFixed(1)}%`;
            })
            .catch(() => undefined)
            .finally(() => {
                readPending = false;
            });
    }, 250);

    const unbindVisibility = bindVisibilityPause(
        () => stopEngine(engine),
        () => void startEngine(engine),
    );

    await startEngine(engine);

    const dispose = () => {
        disposed = true;
        window.clearInterval(readout);
        unbindVisibility();
        clearLimits();
        detachControls();
        stopDeviceLost();
        stopEngine(engine);
        disposeScene(scene);
        disposeRenderBindingSet(streakBindings);
        disposeRenderShader(streakShader);
        disposeComputeBindingSet(simBindings);
        disposeComputeBindingSet(resetBindings);
        disposeComputeShader(simShader);
        disposeComputeShader(resetShader);
        disposeRenderTarget(sceneColor);
        disposeRenderTarget(bloomOut);
        disposeStorageBuffer(particles);
        disposeStorageBuffer(visibleSparks);
        disposeStorageBuffer(drawArgs);
        disposeUniformBuffer(simUniforms);
        disposeUniformBuffer(streakUniforms);
        disposeEngine(engine);
    };
    window.addEventListener("pagehide", dispose, { once: true });
}

void main();
