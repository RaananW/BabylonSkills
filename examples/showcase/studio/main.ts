import {
    StandardToneMapping,
    addTaskAfter,
    addToScene,
    attachControl,
    computeProceduralSkySunColor,
    createArcRotateCamera,
    createBox,
    createCylinder,
    createDirectionalLight,
    createEngine,
    createGround,
    createKeyboardInput,
    createPbrMaterial,
    createPcfDirectionalShadowGenerator,
    createSceneContext,
    createSphere,
    createTorus,
    createVolumetricFogDustTask,
    disposeEngine,
    disposeKeyboardInput,
    disposeScene,
    disposeVolumetricFog,
    enableArcRotateKeyboardControls,
    enableVolumetricFog,
    enableVolumetricFogEnvironmentAmbient,
    enableVolumetricFogFarField,
    enableVolumetricFogSunAttenuation,
    getFrameGraph,
    getFrameGraphTasks,
    getViewMatrix,
    getViewProjectionMatrix,
    interpolateArcRotateCamera,
    isKeyboardKeyDown,
    loadProceduralSkyEnvironment,
    onBeforeRender,
    projectWorldToScreenToRef,
    registerSceneWithShadowSupport,
    resolveCameraViewport,
    setCameraLimits,
    setPbrClearCoat,
    setPbrEmissive,
    setShadowTaskCasterMeshes,
    startEngine,
    stopEngine,
    updateProceduralSkyEnvironment,
    type ArcRotateInterpolationGoal,
    type ProceduralSkyEnvironmentOptions,
    type ScreenProjectionResult,
} from "@babylonjs/lite";
import { bindVisibilityPause, prefersReducedMotion, showFallback } from "../shared/webgpu.js";
import { mountExampleMeta } from "../shared/meta.js";

type MoodKey = "morning" | "golden" | "dusk";

const MOODS: Record<
    MoodKey,
    {
        sky: ProceduralSkyEnvironmentOptions;
        clearColor: { r: number; g: number; b: number; a: number };
        sunIntensity: number;
    }
> = {
    morning: {
        sky: {
            sunDirection: [0.58, 0.45, 0.68],
            luminance: 1.0,
            turbidity: 3.4,
            rayleigh: 1.6,
            mieCoefficient: 0.004,
            mieDirectionalG: 0.78,
        },
        clearColor: { r: 0.12, g: 0.18, b: 0.28, a: 1 },
        sunIntensity: 2.6,
    },
    golden: {
        sky: {
            sunDirection: [0.84, 0.18, 0.51],
            luminance: 0.95,
            turbidity: 6.5,
            rayleigh: 2.6,
            mieCoefficient: 0.008,
            mieDirectionalG: 0.86,
        },
        clearColor: { r: 0.16, g: 0.11, b: 0.1, a: 1 },
        sunIntensity: 2.9,
    },
    dusk: {
        sky: {
            sunDirection: [-0.72, 0.14, 0.68],
            luminance: 0.75,
            turbidity: 5.0,
            rayleigh: 3.2,
            mieCoefficient: 0.006,
            mieDirectionalG: 0.82,
        },
        clearColor: { r: 0.05, g: 0.08, b: 0.17, a: 1 },
        sunIntensity: 1.9,
    },
};

const HOTSPOTS: Record<string, ArcRotateInterpolationGoal> = {
    overview: { alpha: Math.PI / 4, beta: Math.PI / 2.65, radius: 10.5, target: { x: 0, y: 1.6, z: 0 } },
    detail: { alpha: 0.35, beta: 1.32, radius: 4.8, target: { x: 0, y: 1.95, z: 0 } },
    low: { alpha: -0.6, beta: 1.44, radius: 8.6, target: { x: 0, y: 1.8, z: 0 } },
    top: { alpha: Math.PI / 4, beta: 0.24, radius: 11.5, target: { x: 0, y: 1.2, z: 0 } },
};

async function main(): Promise<void> {
    mountExampleMeta("studio");

    if (!("gpu" in navigator)) {
        showFallback(
            "fallback",
            "WebGPU is not available in this browser",
            "Babylon Lite renders via WebGPU. Open this showcase in a recent Chrome, Edge, or Safari with WebGPU enabled.",
        );
        return;
    }

    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const pin = document.getElementById("pin") as HTMLElement;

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
    const initial = MOODS.morning;
    scene.clearColor = initial.clearColor;
    scene.imageProcessing = {
        exposure: 1.02,
        contrast: 1.08,
        toneMappingEnabled: true,
        toneMapping: StandardToneMapping,
    };

    const camera = createArcRotateCamera(Math.PI / 4, Math.PI / 2.65, 10.5, { x: 0, y: 1.6, z: 0 });
    camera.fov = 0.72;
    addToScene(scene, camera);

    enableArcRotateKeyboardControls();
    const detachControls = attachControl(camera, canvas, scene, { keyboard: true });
    const clearLimits = setCameraLimits(
        camera,
        {
            lowerBetaLimit: 0.16,
            upperBetaLimit: Math.PI / 2 - 0.06,
            lowerRadiusLimit: 4.0,
            upperRadiusLimit: 19,
        },
        scene,
    );

    const sky = await loadProceduralSkyEnvironment(scene, initial.sky);

    const sunColor = computeProceduralSkySunColor(initial.sky);
    const sun = createDirectionalLight(
        [-initial.sky.sunDirection[0], -initial.sky.sunDirection[1], -initial.sky.sunDirection[2]],
        initial.sunIntensity,
    );
    sun.diffuse = sunColor;
    sun.specular = sunColor;
    sun.position.set(12, 14, 14);
    addToScene(scene, sun);

    const floor = createGround(engine, { width: 34, height: 34 });
    floor.material = createPbrMaterial({
        baseColorFactor: [0.14, 0.16, 0.2, 1],
        metallicFactor: 0.05,
        roughnessFactor: 0.72,
    });
    floor.receiveShadows = true;
    addToScene(scene, floor);

    const plinth = createCylinder(engine, { height: 0.62, diameter: 4.6, tessellation: 48 });
    plinth.position.y = 0.31;
    plinth.material = createPbrMaterial({
        baseColorFactor: [0.22, 0.24, 0.28, 1],
        metallicFactor: 0.08,
        roughnessFactor: 0.65,
    });
    plinth.receiveShadows = true;
    addToScene(scene, plinth);

    const trimRing = createTorus(engine, { diameter: 4.62, thickness: 0.08, tessellation: 48 });
    trimRing.position.y = 0.62;
    const brassMat = createPbrMaterial({
        baseColorFactor: [0.95, 0.74, 0.32, 1],
        metallicFactor: 1.0,
        roughnessFactor: 0.14,
    });
    trimRing.material = brassMat;
    addToScene(scene, trimRing);

    const coreMat = createPbrMaterial({
        baseColorFactor: [0.68, 0.12, 0.11, 1],
        metallicFactor: 0.12,
        roughnessFactor: 0.18,
    });
    setPbrClearCoat(coreMat, { isEnabled: true, intensity: 1.0, roughness: 0.05 });

    const coreSphere = createSphere(engine, { diameter: 1.55, segments: 40 });
    coreSphere.position.set(0, 1.95, 0);
    coreSphere.material = coreMat;
    addToScene(scene, coreSphere);

    const outerGimbal = createTorus(engine, { diameter: 2.95, thickness: 0.2, tessellation: 56 });
    outerGimbal.position.set(0, 1.95, 0);
    outerGimbal.material = brassMat;
    addToScene(scene, outerGimbal);

    const innerGimbal = createTorus(engine, { diameter: 2.25, thickness: 0.11, tessellation: 48 });
    innerGimbal.position.set(0, 1.95, 0);
    innerGimbal.material = createPbrMaterial({
        baseColorFactor: [0.76, 0.84, 0.94, 1],
        metallicFactor: 0.92,
        roughnessFactor: 0.22,
    });
    addToScene(scene, innerGimbal);

    const beaconMat = createPbrMaterial({
        baseColorFactor: [0.25, 0.8, 1.0, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.2,
    });
    setPbrEmissive(beaconMat, [0.3, 0.85, 1.0]);
    const orbiter = createSphere(engine, { diameter: 0.32, segments: 24 });
    orbiter.material = beaconMat;
    orbiter.position.set(2.2, 2.0, 0);
    addToScene(scene, orbiter);

    const columnMat = createPbrMaterial({
        baseColorFactor: [0.24, 0.27, 0.33, 1],
        metallicFactor: 0.22,
        roughnessFactor: 0.48,
    });
    const columnLeft = createBox(engine, { width: 0.85, height: 4.5, depth: 0.85 });
    columnLeft.position.set(-3.6, 2.25, -1.8);
    columnLeft.material = columnMat;
    columnLeft.receiveShadows = true;
    addToScene(scene, columnLeft);

    const columnRight = createBox(engine, { width: 0.85, height: 3.6, depth: 0.85 });
    columnRight.position.set(3.4, 1.8, -2.4);
    columnRight.material = columnMat;
    columnRight.receiveShadows = true;
    addToScene(scene, columnRight);

    const shadow = createPcfDirectionalShadowGenerator(engine, sun, { mapSize: 1024 });
    sun.shadowGenerator = shadow;
    setShadowTaskCasterMeshes(shadow, [
        plinth,
        coreSphere,
        outerGimbal,
        innerGimbal,
        orbiter,
        columnLeft,
        columnRight,
    ]);

    const fog = enableVolumetricFog(scene, engine, {
        density: 0.005,
        height: 0,
        heightFalloff: 0.24,
        albedo: [0.86, 0.9, 0.96],
        sun,
        sunRadianceScale: 1.8,
        shadowsEnabled: true,
        anisotropy: 0.68,
        maxDistance: 55,
    });
    enableVolumetricFogEnvironmentAmbient(fog, { intensity: 0.5 });
    enableVolumetricFogFarField(fog, { maxOpacity: 0.38 });
    enableVolumetricFogSunAttenuation(fog);

    const sceneTask = getFrameGraphTasks(getFrameGraph(scene)).find((t) => t.name === "scene");
    if (sceneTask) {
        addTaskAfter(
            scene,
            createVolumetricFogDustTask(fog, { count: 1600, radius: 9, size: 0.0055, intensity: 5 }),
            sceneTask,
        );
    }

    await registerSceneWithShadowSupport(scene);

    const keyboard = createKeyboardInput(window);
    const reduced = prefersReducedMotion();
    const projected: ScreenProjectionResult = {
        x: 0,
        y: 0,
        z: 0,
        cssX: 0,
        cssY: 0,
        clipW: 0,
        behindCamera: false,
        clipped: false,
        offscreen: false,
    };

    let elapsed = 0;
    onBeforeRender(scene, (deltaMs) => {
        const dt = Math.min(deltaMs, 100) / 1000;
        if (!reduced) {
            elapsed += dt;
            outerGimbal.rotation.y = elapsed * 0.45;
            outerGimbal.rotation.x = Math.sin(elapsed * 0.6) * 0.38;
            innerGimbal.rotation.z = -elapsed * 0.72;
            innerGimbal.rotation.y = Math.cos(elapsed * 0.45) * 0.5;
            orbiter.position.set(
                Math.cos(elapsed * 0.85) * 2.25,
                1.95 + Math.sin(elapsed * 1.5) * 0.45,
                Math.sin(elapsed * 0.85) * 2.25,
            );
        }

        if (isKeyboardKeyDown(keyboard, "KeyQ")) camera.alpha -= 1.2 * dt;
        if (isKeyboardKeyDown(keyboard, "KeyE")) camera.alpha += 1.2 * dt;

        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            const viewport = resolveCameraViewport(camera, canvas.width, canvas.height);
            projectWorldToScreenToRef(
                { x: 0, y: 2.95, z: 0 },
                getViewMatrix(camera),
                getViewProjectionMatrix(camera, rect.width / rect.height),
                {
                    viewport,
                    backingWidth: canvas.width,
                    backingHeight: canvas.height,
                    cssWidth: rect.width,
                    cssHeight: rect.height,
                },
                projected,
            );
            pin.hidden = projected.behindCamera || projected.offscreen;
            if (!pin.hidden) {
                pin.style.transform = `translate(${projected.cssX.toFixed(1)}px, ${projected.cssY.toFixed(1)}px) translate(-50%, -100%)`;
            }
        }
    });

    const moodButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-preset]"));
    for (const button of moodButtons) {
        button.addEventListener("click", () => {
            const key = button.dataset.preset as MoodKey;
            const mood = MOODS[key];
            if (!mood) return;
            for (const b of moodButtons) {
                const active = b === button;
                b.classList.toggle("active", active);
                b.setAttribute("aria-pressed", String(active));
            }
            const nextColor = computeProceduralSkySunColor(mood.sky);
            sun.direction.set(-mood.sky.sunDirection[0], -mood.sky.sunDirection[1], -mood.sky.sunDirection[2]);
            sun.diffuse = nextColor;
            sun.specular = nextColor;
            sun.intensity = mood.sunIntensity;
            scene.clearColor = mood.clearColor;
            void updateProceduralSkyEnvironment(sky, mood.sky);
        });
    }

    let activeAbort: AbortController | null = null;
    const focusHotspot = async (goal: ArcRotateInterpolationGoal) => {
        activeAbort?.abort();
        if (reduced) {
            if (goal.alpha !== undefined) camera.alpha = goal.alpha;
            if (goal.beta !== undefined) camera.beta = goal.beta;
            if (goal.radius !== undefined) camera.radius = goal.radius;
            if (goal.target) {
                camera.target.x = goal.target.x;
                camera.target.y = goal.target.y;
                camera.target.z = goal.target.z;
            }
            return;
        }
        const controller = new AbortController();
        activeAbort = controller;
        try {
            await interpolateArcRotateCamera(camera, scene, goal, controller.signal, { interpolationFactor: 0.11 });
        } catch {
            // Interrupted by user orbit drag or a newer hotspot click.
        } finally {
            if (activeAbort === controller) activeAbort = null;
        }
    };

    for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-view]")) {
        button.addEventListener("click", () => {
            const goal = HOTSPOTS[button.dataset.view ?? ""];
            if (goal) void focusHotspot(goal);
        });
    }

    const unbindVisibility = bindVisibilityPause(
        () => stopEngine(engine),
        () => void startEngine(engine),
    );

    await startEngine(engine);

    const dispose = () => {
        activeAbort?.abort();
        unbindVisibility();
        disposeKeyboardInput(keyboard);
        clearLimits();
        detachControls();
        stopEngine(engine);
        disposeVolumetricFog(fog);
        disposeScene(scene);
        disposeEngine(engine);
    };
    window.addEventListener("pagehide", dispose, { once: true });
}

void main();
