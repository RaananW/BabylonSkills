import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import "@babylonjs/core/Physics/v2/physicsEngineComponent";
import "@babylonjs/core/Animations/animatable";

import HavokPhysics from "@babylonjs/havok";
import { Animation } from "@babylonjs/core/Animations/animation";
import { CubicEase, EasingFunction } from "@babylonjs/core/Animations/easing";
import type { AudioEngineV2 } from "@babylonjs/core/AudioV2/abstractAudio/audioEngineV2";
import type { StaticSound } from "@babylonjs/core/AudioV2/abstractAudio/staticSound";
import { CreateAudioEngineAsync } from "@babylonjs/core/AudioV2/webAudio/webAudioEngine";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine } from "@babylonjs/core/Engines/engine";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { EquiRectangularCubeTexture } from "@babylonjs/core/Materials/Textures/equiRectangularCubeTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePolyhedron } from "@babylonjs/core/Meshes/Builders/polyhedronBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import {
    PhysicsEventType,
    PhysicsMotionType,
    PhysicsShapeType,
} from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeBox } from "@babylonjs/core/Physics/v2/physicsShape";
import { Scene } from "@babylonjs/core/scene";

import { mountExampleMeta } from "../shared/meta.js";
import { bindVisibilityPause, prefersReducedMotion, showFallback } from "../shared/webgpu.js";

interface DynamicBody {
    mesh: Mesh;
    aggregate: PhysicsAggregate;
}

function createRadialTexture(
    scene: Scene,
    name: string,
    center: string,
    middle: string,
    edge: string,
): DynamicTexture {
    const texture = new DynamicTexture(name, { width: 96, height: 96 }, scene, false);
    const context = texture.getContext();
    const gradient = context.createRadialGradient(48, 48, 1, 48, 48, 46);
    gradient.addColorStop(0, center);
    gradient.addColorStop(0.35, middle);
    gradient.addColorStop(1, edge);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 96, 96);
    texture.hasAlpha = true;
    texture.update();
    return texture;
}

function createProceduralEnvironment(scene: Scene): EquiRectangularCubeTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("Could not create the procedural foundry environment.");
    }

    const sky = context.createLinearGradient(0, 0, 0, canvas.height);
    sky.addColorStop(0, "#07101f");
    sky.addColorStop(0.48, "#162033");
    sky.addColorStop(0.76, "#4a2515");
    sky.addColorStop(1, "#100805");
    context.fillStyle = sky;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const forgeGlow = context.createRadialGradient(110, 178, 2, 110, 178, 96);
    forgeGlow.addColorStop(0, "rgba(255,230,150,1)");
    forgeGlow.addColorStop(0.18, "rgba(255,119,35,0.8)");
    forgeGlow.addColorStop(1, "rgba(255,70,10,0)");
    context.fillStyle = forgeGlow;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const environment = new EquiRectangularCubeTexture(canvas.toDataURL("image/png"), scene, 128, false, false);
    scene.environmentTexture = environment;
    scene.environmentIntensity = 0.62;
    return environment;
}

function createProceduralAudioBuffer(kind: "clank" | "chime"): AudioBuffer {
    const sampleRate = 32_000;
    const duration = kind === "clank" ? 0.62 : 0.48;
    const frameCount = Math.ceil(sampleRate * duration);
    const offline = new OfflineAudioContext(1, frameCount, sampleRate);
    const buffer = offline.createBuffer(1, frameCount, sampleRate);
    const channel = buffer.getChannelData(0);
    const partials =
        kind === "clank"
            ? [
                  [185, 0.58, 5.2],
                  [431, 0.34, 8.5],
                  [713, 0.2, 12.5],
                  [1_107, 0.12, 18],
              ]
            : [
                  [523.25, 0.52, 4.2],
                  [783.99, 0.32, 6.2],
                  [1_318.51, 0.2, 9.5],
              ];

    for (let index = 0; index < frameCount; index++) {
        const time = index / sampleRate;
        const attack = Math.min(1, time / 0.004);
        let value = 0;
        for (const [frequency, amplitude, decay] of partials) {
            value += Math.sin(Math.PI * 2 * frequency * time) * amplitude * Math.exp(-time * decay);
        }
        if (kind === "clank" && time < 0.025) {
            const noise = Math.sin(index * 12.9898) * 43758.5453;
            value += (noise - Math.floor(noise) - 0.5) * 0.28 * (1 - time / 0.025);
        }
        channel[index] = Math.max(-1, Math.min(1, value * attack * 0.72));
    }

    return buffer;
}

async function createBabylonEngine(
    canvas: HTMLCanvasElement,
): Promise<{ engine: AbstractEngine; backend: "WebGPU" | "WebGL2" }> {
    if (await WebGPUEngine.IsSupportedAsync) {
        try {
            const webgpu = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
            await webgpu.initAsync();
            return { engine: webgpu, backend: "WebGPU" };
        } catch {
            // A blocked or lost WebGPU adapter falls through to Babylon.js WebGL2.
        }
    }

    const webgl = new Engine(canvas, true, {
        adaptToDeviceRatio: true,
        preserveDrawingBuffer: false,
        stencil: true,
    });
    if (webgl.webGLVersion < 2) {
        webgl.dispose();
        throw new Error("This showcase requires WebGPU or WebGL2.");
    }
    return { engine: webgl, backend: "WebGL2" };
}

async function main(): Promise<void> {
    mountExampleMeta("physics-forge");

    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement | null;
    if (!canvas) {
        return;
    }

    let engine: AbstractEngine;
    let backend: "WebGPU" | "WebGL2";
    try {
        ({ engine, backend } = await createBabylonEngine(canvas));
    } catch (error) {
        showFallback(
            "fallback",
            "3D Graphics Unavailable",
            error instanceof Error ? error.message : "Could not initialize WebGPU or WebGL2.",
        );
        return;
    }

    const backendBadge = document.getElementById("backendBadge");
    if (backendBadge) {
        backendBadge.textContent = backend;
    }

    engine.setHardwareScalingLevel(Math.max(1, window.devicePixelRatio / 1.75));

    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.018, 0.025, 0.045, 1);
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.exposure = 1.22;
    scene.imageProcessingConfiguration.contrast = 1.12;
    createProceduralEnvironment(scene);

    const camera = new ArcRotateCamera(
        "forgeCamera",
        -Math.PI / 2.45,
        Math.PI / 2.75,
        15.5,
        new Vector3(0, 2.1, -0.5),
        scene,
    );
    camera.attachControl(canvas, true);
    camera.lowerRadiusLimit = 8;
    camera.upperRadiusLimit = 23;
    camera.lowerBetaLimit = 0.32;
    camera.upperBetaLimit = Math.PI / 2.06;
    camera.wheelDeltaPercentage = 0.012;
    camera.minZ = 0.1;
    camera.maxZ = 100;

    const fill = new HemisphericLight("coolFill", new Vector3(0.15, 1, 0.2), scene);
    fill.intensity = 0.42;
    fill.diffuse = new Color3(0.48, 0.62, 0.9);
    fill.groundColor = new Color3(0.08, 0.035, 0.025);

    const key = new DirectionalLight("warmKey", new Vector3(-0.55, -0.9, 0.3), scene);
    key.position = new Vector3(8, 15, -7);
    key.intensity = 3.2;
    key.diffuse = new Color3(1, 0.79, 0.57);
    key.autoCalcShadowZBounds = true;

    const crucibleLight = new PointLight("crucibleLight", new Vector3(-3.2, 1.45, 0.8), scene);
    crucibleLight.diffuse = new Color3(1, 0.3, 0.055);
    crucibleLight.specular = new Color3(1, 0.55, 0.2);
    crucibleLight.intensity = 28;
    crucibleLight.range = 11;

    const shadows = new ShadowGenerator(2048, key);
    shadows.usePercentageCloserFiltering = true;
    shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    shadows.bias = 0.00045;
    shadows.normalBias = 0.018;

    const makeMaterial = (
        name: string,
        albedo: Color3,
        metallic: number,
        roughness: number,
        emissive = Color3.Black(),
    ): PBRMaterial => {
        const material = new PBRMaterial(name, scene);
        material.albedoColor = albedo;
        material.metallic = metallic;
        material.roughness = roughness;
        material.emissiveColor = emissive;
        return material;
    };

    const iron = makeMaterial("blackenedIron", new Color3(0.085, 0.1, 0.13), 0.88, 0.36);
    const floorMaterial = makeMaterial("forgeFloor", new Color3(0.105, 0.12, 0.145), 0.72, 0.58);
    const brass = makeMaterial("wornBrass", new Color3(0.58, 0.28, 0.075), 0.92, 0.28);
    const steel = makeMaterial("forgedSteel", new Color3(0.55, 0.64, 0.72), 0.95, 0.2);
    const crateMaterial = makeMaterial("heatTintedCrate", new Color3(0.34, 0.16, 0.065), 0.78, 0.32);
    const liftMaterial = makeMaterial(
        "liftMaterial",
        new Color3(0.18, 0.22, 0.27),
        0.93,
        0.25,
        new Color3(0.012, 0.08, 0.11),
    );
    const moltenMaterial = makeMaterial(
        "moltenMetal",
        new Color3(0.68, 0.12, 0.015),
        0.42,
        0.2,
        new Color3(2.2, 0.34, 0.025),
    );
    const ringMaterial = makeMaterial(
        "scoringRing",
        new Color3(0.03, 0.35, 0.46),
        0.62,
        0.18,
        new Color3(0.04, 1.25, 1.8),
    );
    const gateMaterial = makeMaterial(
        "blastGate",
        new Color3(0.3, 0.13, 0.035),
        0.9,
        0.3,
        new Color3(0.12, 0.025, 0.005),
    );

    const havok = await HavokPhysics();
    const physics = new HavokPlugin(true, havok);
    scene.enablePhysics(new Vector3(0, -9.8, 0), physics);

    const floor = CreateBox("arenaFloor", { width: 12, height: 0.4, depth: 12 }, scene);
    floor.position.y = -0.2;
    floor.material = floorMaterial;
    floor.receiveShadows = true;
    new PhysicsAggregate(floor, PhysicsShapeType.BOX, { mass: 0, friction: 0.72, restitution: 0.22 }, scene);

    const staticBox = (
        name: string,
        position: Vector3,
        dimensions: { width: number; height: number; depth: number },
        material = iron,
    ): Mesh => {
        const mesh = CreateBox(name, dimensions, scene);
        mesh.position.copyFrom(position);
        mesh.material = material;
        mesh.receiveShadows = true;
        shadows.addShadowCaster(mesh);
        new PhysicsAggregate(mesh, PhysicsShapeType.BOX, { mass: 0, friction: 0.62, restitution: 0.28 }, scene);
        return mesh;
    };

    staticBox("northCurb", new Vector3(0, 0.45, -5.75), { width: 12, height: 0.9, depth: 0.5 });
    staticBox("southCurb", new Vector3(0, 0.45, 5.75), { width: 12, height: 0.9, depth: 0.5 });
    staticBox("westCurb", new Vector3(-5.75, 0.45, 0), { width: 0.5, height: 0.9, depth: 12 });
    staticBox("eastNorth", new Vector3(5.75, 0.8, -4.25), { width: 0.5, height: 1.6, depth: 3 });
    staticBox("eastSouth", new Vector3(5.75, 0.8, 4.25), { width: 0.5, height: 1.6, depth: 3 });
    staticBox("gateLintel", new Vector3(5.75, 3.65, 0), { width: 0.65, height: 0.5, depth: 5.5 }, brass);

    const crucible = CreateCylinder(
        "crucible",
        { diameterTop: 2.2, diameterBottom: 1.7, height: 1.2, tessellation: 48 },
        scene,
    );
    crucible.position.set(-3.2, 0.6, 0.8);
    crucible.material = iron;
    crucible.receiveShadows = true;
    shadows.addShadowCaster(crucible);
    new PhysicsAggregate(crucible, PhysicsShapeType.CYLINDER, { mass: 0, friction: 0.55, restitution: 0.2 }, scene);

    const moltenPool = CreateCylinder("moltenPool", { diameter: 1.72, height: 0.1, tessellation: 48 }, scene);
    moltenPool.position.set(-3.2, 1.18, 0.8);
    moltenPool.material = moltenMaterial;

    const crucibleRim = CreateTorus("crucibleRim", { diameter: 2.2, thickness: 0.16, tessellation: 48 }, scene);
    crucibleRim.position.set(-3.2, 1.22, 0.8);
    crucibleRim.material = brass;
    shadows.addShadowCaster(crucibleRim);

    const lift = CreateBox("kinematicLift", { width: 3.15, height: 0.34, depth: 3.15 }, scene);
    lift.position.set(0, 0.62, -1.35);
    lift.rotationQuaternion = Quaternion.Identity();
    lift.material = liftMaterial;
    lift.receiveShadows = true;
    shadows.addShadowCaster(lift);
    const liftBody = new PhysicsBody(lift, PhysicsMotionType.ANIMATED, false, scene);
    liftBody.shape = new PhysicsShapeBox(
        Vector3.Zero(),
        Quaternion.Identity(),
        new Vector3(3.15, 0.34, 3.15),
        scene,
    );

    for (const x of [-1.25, 1.25]) {
        for (const z of [-2.6, -0.1]) {
            const piston = CreateCylinder(
                `liftPiston_${x}_${z}`,
                { diameter: 0.22, height: 1.5, tessellation: 16 },
                scene,
            );
            piston.position.set(x, 0.35, z);
            piston.material = brass;
        }
    }

    const scoringRing = CreateTorus(
        "scoringRing",
        { diameter: 3.35, thickness: 0.18, tessellation: 64 },
        scene,
    );
    scoringRing.position.set(0, 5.25, -1.35);
    scoringRing.material = ringMaterial;
    shadows.addShadowCaster(scoringRing);

    const triggerNode = new TransformNode("scoringTrigger", scene);
    triggerNode.position.copyFrom(scoringRing.position);
    triggerNode.rotationQuaternion = Quaternion.Identity();
    const triggerBody = new PhysicsBody(triggerNode, PhysicsMotionType.STATIC, false, scene);
    const triggerShape = new PhysicsShapeBox(
        Vector3.Zero(),
        Quaternion.Identity(),
        new Vector3(2.7, 0.48, 2.7),
        scene,
    );
    triggerShape.isTrigger = true;
    triggerBody.shape = triggerShape;

    staticBox("ringColumnLeft", new Vector3(-1.85, 2.45, -1.35), { width: 0.18, height: 4.9, depth: 0.18 }, brass);
    staticBox("ringColumnRight", new Vector3(1.85, 2.45, -1.35), { width: 0.18, height: 4.9, depth: 0.18 }, brass);

    const gateClosedY = 1.7;
    const gateOpenY = 5.25;
    const gate = CreateBox("blastGate", { width: 0.38, height: 3.2, depth: 5.2 }, scene);
    gate.position.set(5.72, gateClosedY, 0);
    gate.rotationQuaternion = Quaternion.Identity();
    gate.material = gateMaterial;
    gate.receiveShadows = true;
    shadows.addShadowCaster(gate);
    const gateBody = new PhysicsBody(gate, PhysicsMotionType.ANIMATED, false, scene);
    gateBody.shape = new PhysicsShapeBox(
        Vector3.Zero(),
        Quaternion.Identity(),
        new Vector3(0.38, 3.2, 5.2),
        scene,
    );
    gateBody.disablePreStep = false;

    const fireTexture = createRadialTexture(
        scene,
        "softFireGlow",
        "rgba(255,255,225,1)",
        "rgba(255,110,24,0.86)",
        "rgba(110,8,0,0)",
    );
    const sparkTexture = createRadialTexture(
        scene,
        "sharpSparkGlow",
        "rgba(255,255,255,1)",
        "rgba(80,230,255,0.9)",
        "rgba(0,90,255,0)",
    );

    const fire = new ParticleSystem("crucibleFire", 900, scene);
    fire.particleTexture = fireTexture;
    fire.emitter = new Vector3(-3.2, 1.15, 0.8);
    fire.createConeEmitter(0.72, Math.PI / 8);
    fire.minLifeTime = 0.35;
    fire.maxLifeTime = 0.92;
    fire.emitRate = 360;
    fire.minSize = 0.18;
    fire.maxSize = 0.62;
    fire.minEmitPower = 1.1;
    fire.maxEmitPower = 2.9;
    fire.gravity = new Vector3(0, 1.7, 0);
    fire.blendMode = ParticleSystem.BLENDMODE_ADD;
    fire.addSizeGradient(0, 0.2);
    fire.addSizeGradient(0.45, 0.75);
    fire.addSizeGradient(1, 0.05);
    fire.addColorGradient(0, new Color4(1, 0.98, 0.65, 1));
    fire.addColorGradient(0.48, new Color4(1, 0.25, 0.025, 0.85));
    fire.addColorGradient(1, new Color4(0.18, 0.01, 0, 0));
    fire.start();

    const embers = new ParticleSystem("crucibleEmbers", 650, scene);
    embers.particleTexture = fireTexture;
    embers.emitter = new Vector3(-3.2, 1.2, 0.8);
    embers.createBoxEmitter(
        new Vector3(-0.75, 0.4, -0.75),
        new Vector3(0.75, 2.4, 0.75),
        new Vector3(-0.65, 0, -0.65),
        new Vector3(0.65, 0.1, 0.65),
    );
    embers.minLifeTime = 0.9;
    embers.maxLifeTime = 2.4;
    embers.emitRate = 90;
    embers.minSize = 0.035;
    embers.maxSize = 0.12;
    embers.minEmitPower = 0.8;
    embers.maxEmitPower = 2.2;
    embers.gravity = new Vector3(0, 0.55, 0);
    embers.blendMode = ParticleSystem.BLENDMODE_ADD;
    embers.color1 = new Color4(1, 0.72, 0.16, 1);
    embers.color2 = new Color4(1, 0.18, 0.015, 1);
    embers.colorDead = new Color4(0.2, 0.01, 0, 0);
    embers.start();

    const celebration = new ParticleSystem("scoreBurst", 1_100, scene);
    celebration.particleTexture = sparkTexture;
    celebration.emitter = scoringRing.position.clone();
    celebration.createSphereEmitter(0.32);
    celebration.emitRate = 0;
    celebration.minLifeTime = 0.28;
    celebration.maxLifeTime = 0.85;
    celebration.minSize = 0.045;
    celebration.maxSize = 0.16;
    celebration.minEmitPower = 3;
    celebration.maxEmitPower = 8;
    celebration.gravity = new Vector3(0, -6.5, 0);
    celebration.blendMode = ParticleSystem.BLENDMODE_ADD;
    celebration.color1 = new Color4(0.2, 1, 1, 1);
    celebration.color2 = new Color4(1, 0.5, 0.08, 1);
    celebration.colorDead = new Color4(0.04, 0.2, 0.3, 0);
    celebration.start();

    const arenaAudioEmitter = new TransformNode("arenaAudioEmitter", scene);
    arenaAudioEmitter.position.set(0, 1, -1);
    let audioEngine: AudioEngineV2 | null = null;
    let clankSound: StaticSound | null = null;
    let chimeSound: StaticSound | null = null;
    let soundEnabled = false;
    let lastClankAt = 0;

    const soundBtn = document.getElementById("soundBtn") as HTMLButtonElement | null;

    const initializeAudio = async (): Promise<boolean> => {
        try {
            if (!audioEngine) {
                audioEngine = await CreateAudioEngineAsync({
                    volume: 0.9,
                    listenerEnabled: true,
                    listenerAutoUpdate: true,
                    resumeOnInteraction: true,
                    disableDefaultUI: true,
                });
                audioEngine.listener.attach(camera);
                clankSound = await audioEngine.createSoundAsync("metalClank", createProceduralAudioBuffer("clank"), {
                    maxInstances: 8,
                    spatialEnabled: true,
                    spatialAutoUpdate: true,
                    spatialDistanceModel: "inverse",
                    spatialMinDistance: 2,
                    spatialRolloffFactor: 1.25,
                    spatialPanningModel: "HRTF",
                });
                clankSound.spatial.attach(arenaAudioEmitter);
                chimeSound = await audioEngine.createSoundAsync("scoreChime", createProceduralAudioBuffer("chime"), {
                    maxInstances: 5,
                    spatialEnabled: true,
                    spatialAutoUpdate: true,
                    spatialDistanceModel: "inverse",
                    spatialMinDistance: 2.5,
                    spatialRolloffFactor: 1,
                    spatialPanningModel: "HRTF",
                });
                chimeSound.spatial.attach(scoringRing);
            }
            await audioEngine.unlockAsync();
            await audioEngine.resumeAsync();
            audioEngine.volume = 0.9;
            return true;
        } catch {
            return false;
        }
    };

    const playClank = (position: Vector3, strength: number): void => {
        if (!soundEnabled || !clankSound) {
            return;
        }
        const now = performance.now();
        if (now - lastClankAt < 90) {
            return;
        }
        lastClankAt = now;
        arenaAudioEmitter.position.copyFrom(position);
        clankSound.play({ volume: Math.min(1, 0.18 + strength * 0.055) });
    };

    const dynamicBodies: DynamicBody[] = [];
    const dynamicBodySet = new Set<PhysicsBody>();
    const maxBodies = 28;
    let spawnIndex = 0;
    let score = 0;
    let liftTime = 0;
    let gateOpen = false;
    let gateAnimating = false;

    const scoreBadge = document.getElementById("scoreBadge");
    const updateScoreBadge = (): void => {
        if (scoreBadge) {
            scoreBadge.textContent = `Forge score · ${score}`;
        }
    };

    const removeOldestBody = (): void => {
        const oldest = dynamicBodies.shift();
        if (!oldest) {
            return;
        }
        dynamicBodySet.delete(oldest.aggregate.body);
        oldest.aggregate.dispose();
        oldest.mesh.dispose(false, false);
    };

    const addDynamicBody = (kind: "sphere" | "crate", height?: number): void => {
        while (dynamicBodies.length >= maxBodies) {
            removeOldestBody();
        }

        const id = spawnIndex++;
        const angle = id * 2.399963;
        const radius = 0.2 + ((id * 0.37) % 0.72);
        let mesh: Mesh;
        let shape: PhysicsShapeType;
        let mass: number;

        if (kind === "sphere") {
            mesh = CreateSphere(`metalSphere_${id}`, { diameter: 0.76, segments: 24 }, scene);
            mesh.material = steel;
            shape = PhysicsShapeType.SPHERE;
            mass = 1.45;
        } else {
            mesh = CreatePolyhedron(
                `beveledCrate_${id}`,
                { type: 4, sizeX: 0.56, sizeY: 0.48, sizeZ: 0.56, flat: true },
                scene,
            );
            mesh.material = crateMaterial;
            shape = PhysicsShapeType.BOX;
            mass = 2.35;
        }

        mesh.position.set(
            Math.cos(angle) * radius,
            height ?? 6.4 + (id % 4) * 0.72,
            -1.35 + Math.sin(angle) * radius,
        );
        mesh.rotation.set(id * 0.17, id * 0.31, id * 0.13);
        mesh.receiveShadows = true;
        shadows.addShadowCaster(mesh);

        const aggregate = new PhysicsAggregate(
            mesh,
            shape,
            { mass, friction: 0.5, restitution: kind === "sphere" ? 0.58 : 0.28 },
            scene,
        );
        aggregate.body.setAngularVelocity(new Vector3(0.4 + (id % 3) * 0.2, 0.7, -0.35));
        aggregate.body.setCollisionCallbackEnabled(true);
        aggregate.body.getCollisionObservable().add((event) => {
            if (event.type === PhysicsEventType.COLLISION_STARTED && event.impulse > 1.4) {
                playClank(event.point ?? mesh.getAbsolutePosition(), event.impulse);
            }
        });
        dynamicBodies.push({ mesh, aggregate });
        dynamicBodySet.add(aggregate.body);
    };

    const spawnInitialBodies = (): void => {
        for (let index = 0; index < 8; index++) {
            addDynamicBody(index % 2 === 0 ? "sphere" : "crate", 3.4 + index * 0.72);
        }
    };

    const flashScoringRing = (): void => {
        const base = new Color3(0.04, 1.25, 1.8);
        const flash = new Animation(
            "ringFlash",
            "emissiveColor",
            60,
            Animation.ANIMATIONTYPE_COLOR3,
            Animation.ANIMATIONLOOPMODE_CONSTANT,
        );
        flash.setKeys([
            { frame: 0, value: base },
            { frame: 5, value: new Color3(3.2, 2.5, 0.5) },
            { frame: 22, value: base },
        ]);
        const easing = new CubicEase();
        easing.setEasingMode(EasingFunction.EASINGMODE_EASEOUT);
        flash.setEasingFunction(easing);
        scene.beginDirectAnimation(ringMaterial, [flash], 0, 22, false);
    };

    physics.onTriggerCollisionObservable.add((event) => {
        if (event.type !== PhysicsEventType.TRIGGER_ENTERED) {
            return;
        }
        const other =
            event.collider === triggerBody
                ? event.collidedAgainst
                : event.collidedAgainst === triggerBody
                  ? event.collider
                  : null;
        if (!other || !dynamicBodySet.has(other)) {
            return;
        }

        score++;
        updateScoreBadge();
        flashScoringRing();
        celebration.emitter = scoringRing.position.clone();
        celebration.manualEmitCount = 180;
        if (soundEnabled) {
            chimeSound?.play({ volume: 0.9 });
        }
    });

    const gateBtn = document.getElementById("gateBtn") as HTMLButtonElement | null;
    const animateGate = (open: boolean): void => {
        if (gateAnimating || gateOpen === open) {
            return;
        }
        gateAnimating = true;
        gateBtn?.setAttribute("disabled", "");

        const endFrame = prefersReducedMotion() ? 1 : 54;
        const animation = new Animation(
            "blastGateLift",
            "position.y",
            60,
            Animation.ANIMATIONTYPE_FLOAT,
            Animation.ANIMATIONLOOPMODE_CONSTANT,
        );
        animation.setKeys([
            { frame: 0, value: gate.position.y },
            { frame: endFrame, value: open ? gateOpenY : gateClosedY },
        ]);
        const easing = new CubicEase();
        easing.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);
        animation.setEasingFunction(easing);

        scene.beginDirectAnimation(gate, [animation], 0, endFrame, false, 1, () => {
            gateOpen = open;
            gateAnimating = false;
            gateBtn?.removeAttribute("disabled");
            if (gateBtn) {
                gateBtn.textContent = gateOpen ? "Close Gate" : "Open Gate";
                gateBtn.classList.toggle("active", gateOpen);
                gateBtn.setAttribute("aria-pressed", String(gateOpen));
            }
        });
    };

    spawnInitialBodies();

    scene.onBeforeRenderObservable.add(() => {
        const deltaSeconds = Math.min(engine.getDeltaTime() / 1_000, 0.05);
        liftTime += deltaSeconds;
        const phase = liftTime * Math.PI * 3.8;
        const liftY = 0.72 + (Math.sin(phase) * 0.5 + 0.5) * 1.42;
        const liftPosition = new Vector3(0, liftY, -1.35);
        lift.position.copyFrom(liftPosition);
        liftBody.setTargetTransform(liftPosition, Quaternion.Identity());
        gateBody.setTargetTransform(gate.position, gate.rotationQuaternion ?? Quaternion.Identity());
        crucibleLight.intensity = 25 + Math.sin(liftTime * 8.2) * 4.2 + Math.sin(liftTime * 13.7) * 1.8;
        moltenPool.scaling.setAll(1 + Math.sin(liftTime * 5.5) * 0.025);
    });

    const gravityInput = document.getElementById("gravity") as HTMLInputElement | null;
    const gravityOutput = document.getElementById("gravityOut");
    gravityInput?.addEventListener("input", () => {
        const strength = Number(gravityInput.value);
        physics.setGravity(new Vector3(0, -strength, 0));
        if (gravityOutput) {
            gravityOutput.textContent = `${strength.toFixed(1)} m/s²`;
        }
    });

    document.getElementById("dropCrateBtn")?.addEventListener("click", () => addDynamicBody("crate"));
    document.getElementById("dropSphereBtn")?.addEventListener("click", () => addDynamicBody("sphere"));

    document.getElementById("pulseBtn")?.addEventListener("click", () => {
        const center = new Vector3(0, 0.8, -1.35);
        for (const entry of dynamicBodies) {
            const position = entry.mesh.getAbsolutePosition();
            const outward = position.subtract(center);
            outward.y = Math.max(0.4, outward.y * 0.25);
            const distance = Math.max(0.7, outward.length());
            outward.normalize();
            entry.aggregate.body.applyImpulse(outward.scale(8 / distance).add(new Vector3(0, 8.5, 0)), position);
        }
        celebration.emitter = center;
        celebration.manualEmitCount = 120;
        playClank(center, 8);
    });

    gateBtn?.addEventListener("click", () => animateGate(!gateOpen));

    soundBtn?.addEventListener("click", async () => {
        if (!soundEnabled) {
            const ready = await initializeAudio();
            if (!ready) {
                soundBtn.textContent = "Audio Unavailable";
                soundBtn.disabled = true;
                return;
            }
            soundEnabled = true;
        } else {
            soundEnabled = false;
            if (audioEngine) {
                audioEngine.volume = 0;
            }
        }
        soundBtn.textContent = soundEnabled ? "Sound On" : "Sound Off";
        soundBtn.classList.toggle("active", soundEnabled);
        soundBtn.setAttribute("aria-pressed", String(soundEnabled));
    });

    document.getElementById("resetBtn")?.addEventListener("click", () => {
        while (dynamicBodies.length > 0) {
            removeOldestBody();
        }
        score = 0;
        liftTime = 0;
        spawnIndex = 0;
        updateScoreBadge();
        physics.setGravity(new Vector3(0, -9.8, 0));
        if (gravityInput) {
            gravityInput.value = "9.8";
        }
        if (gravityOutput) {
            gravityOutput.textContent = "9.8 m/s²";
        }
        scene.stopAnimation(gate);
        gate.position.y = gateClosedY;
        gateBody.setTargetTransform(gate.position, gate.rotationQuaternion ?? Quaternion.Identity());
        gateOpen = false;
        gateAnimating = false;
        gateBtn?.removeAttribute("disabled");
        if (gateBtn) {
            gateBtn.textContent = "Open Gate";
            gateBtn.classList.remove("active");
            gateBtn.setAttribute("aria-pressed", "false");
        }
        spawnInitialBodies();
    });

    let hidden = document.hidden;
    const renderFrame = (): void => {
        if (!hidden) {
            scene.render();
        }
    };
    engine.runRenderLoop(renderFrame);

    const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);

    const unbindVisibility = bindVisibilityPause(
        () => {
            hidden = true;
            fire.stop();
            embers.stop();
        },
        () => {
            hidden = false;
            fire.start();
            embers.start();
        },
    );

    let disposed = false;
    const teardown = (): void => {
        if (disposed) {
            return;
        }
        disposed = true;
        unbindVisibility();
        resizeObserver.disconnect();
        engine.stopRenderLoop(renderFrame);
        audioEngine?.dispose();
        scene.dispose();
        engine.dispose();
    };
    window.addEventListener("pagehide", teardown, { once: true });
}

void main().catch((error: unknown) => {
    showFallback(
        "fallback",
        "Forge Initialization Failed",
        error instanceof Error ? error.message : "The physics forge could not be started.",
    );
});
