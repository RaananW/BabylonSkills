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
    createPbrMaterial,
    createPcfDirectionalShadowGenerator,
    createSceneContext,
    createSphere,
    createTorus,
    createVolumetricFogDustTask,
    disposeEngine,
    disposeScene,
    disposeVolumetricFog,
    enableVolumetricFog,
    enableVolumetricFogEnvironmentAmbient,
    enableVolumetricFogFarField,
    enableVolumetricFogSunAttenuation,
    getFrameGraph,
    getFrameGraphTasks,
    loadProceduralSkyEnvironment,
    onBeforeRender,
    registerSceneWithShadowSupport,
    setShadowTaskCasterMeshes,
    startEngine,
    stopEngine,
    updateProceduralSkyEnvironment,
    type ProceduralSkyEnvironmentOptions,
} from "@babylonjs/lite";

const SKY_PRESETS: Record<"morning" | "golden", ProceduralSkyEnvironmentOptions> = {
    morning: {
        sunDirection: [0.58, 0.45, 0.68],
        luminance: 1.0,
        turbidity: 3.5,
        rayleigh: 1.6,
        mieCoefficient: 0.004,
        mieDirectionalG: 0.78,
    },
    golden: {
        sunDirection: [0.84, 0.18, 0.51],
        luminance: 0.95,
        turbidity: 6.5,
        rayleigh: 2.6,
        mieCoefficient: 0.008,
        mieDirectionalG: 0.86,
    },
};

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    if (!("gpu" in navigator)) return;

    const engine = await createEngine(canvas, { msaaSamples: 4 });
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.14, g: 0.2, b: 0.3, a: 1 };

    const camera = createArcRotateCamera(Math.PI / 4, Math.PI / 2.65, 11, { x: 0, y: 1.4, z: 0 });
    camera.lowerRadiusLimit = 5;
    camera.upperRadiusLimit = 20;
    camera.upperBetaLimit = Math.PI / 2 - 0.06;
    addToScene(scene, camera);
    const detachControls = attachControl(camera, canvas);

    const initialSky = SKY_PRESETS.morning;
    const sky = await loadProceduralSkyEnvironment(scene, initialSky);

    const sunColor = computeProceduralSkySunColor(initialSky);
    const sun = createDirectionalLight(
        [-initialSky.sunDirection[0], -initialSky.sunDirection[1], -initialSky.sunDirection[2]],
        2.6,
    );
    sun.diffuse = sunColor;
    sun.specular = sunColor;
    sun.position.set(12, 14, 14);
    addToScene(scene, sun);

    const floor = createGround(engine, { width: 32, height: 32 });
    floor.material = createPbrMaterial({
        baseColorFactor: [0.42, 0.44, 0.48, 1],
        metallicFactor: 0.0,
        roughnessFactor: 0.84,
    });
    floor.receiveShadows = true;
    addToScene(scene, floor);

    const plinth = createCylinder(engine, { height: 0.6, diameter: 4.4, tessellation: 40 });
    plinth.position.y = 0.3;
    plinth.material = createPbrMaterial({
        baseColorFactor: [0.68, 0.66, 0.62, 1],
        metallicFactor: 0.0,
        roughnessFactor: 0.88,
    });
    plinth.receiveShadows = true;
    addToScene(scene, plinth);

    const coreSphere = createSphere(engine, { diameter: 1.5, segments: 32 });
    coreSphere.position.set(0, 1.85, 0);
    coreSphere.material = createPbrMaterial({
        baseColorFactor: [0.82, 0.34, 0.24, 1],
        metallicFactor: 0.0,
        roughnessFactor: 0.24,
    });
    addToScene(scene, coreSphere);

    const brassRing = createTorus(engine, { diameter: 2.8, thickness: 0.22, tessellation: 48 });
    brassRing.position.set(0, 1.85, 0);
    brassRing.material = createPbrMaterial({
        baseColorFactor: [0.92, 0.74, 0.38, 1],
        metallicFactor: 1.0,
        roughnessFactor: 0.16,
    });
    addToScene(scene, brassRing);

    const columnLeft = createBox(engine, { width: 0.8, height: 4.2, depth: 0.8 });
    columnLeft.position.set(-3.4, 2.1, -1.6);
    columnLeft.material = createPbrMaterial({
        baseColorFactor: [0.58, 0.61, 0.66, 1],
        metallicFactor: 0.15,
        roughnessFactor: 0.52,
    });
    columnLeft.receiveShadows = true;
    addToScene(scene, columnLeft);

    const columnRight = createBox(engine, { width: 0.8, height: 3.4, depth: 0.8 });
    columnRight.position.set(3.2, 1.7, -2.2);
    columnRight.material = createPbrMaterial({
        baseColorFactor: [0.58, 0.61, 0.66, 1],
        metallicFactor: 0.15,
        roughnessFactor: 0.52,
    });
    columnRight.receiveShadows = true;
    addToScene(scene, columnRight);

    const shadow = createPcfDirectionalShadowGenerator(engine, sun, { mapSize: 1024 });
    sun.shadowGenerator = shadow;
    setShadowTaskCasterMeshes(shadow, [plinth, coreSphere, brassRing, columnLeft, columnRight]);

    scene.imageProcessing = {
        exposure: 1.0,
        contrast: 1.08,
        toneMappingEnabled: true,
        toneMapping: StandardToneMapping,
    };

    const fog = enableVolumetricFog(scene, engine, {
        density: 0.012,
        height: 0,
        heightFalloff: 0.2,
        albedo: [0.9, 0.93, 0.98],
        sun,
        sunRadianceScale: 1.5,
        shadowsEnabled: true,
        anisotropy: 0.6,
        maxDistance: 50,
    });
    enableVolumetricFogEnvironmentAmbient(fog, { intensity: 0.7 });
    enableVolumetricFogFarField(fog, { maxOpacity: 0.6 });
    enableVolumetricFogSunAttenuation(fog);

    const sceneTask = getFrameGraphTasks(getFrameGraph(scene)).find((t) => t.name === "scene");
    if (sceneTask) {
        addTaskAfter(scene, createVolumetricFogDustTask(fog, { count: 4000, radius: 9, size: 0.008, intensity: 7 }), sceneTask);
    }

    await registerSceneWithShadowSupport(scene);

    const controls = document.getElementById("controls");
    if (controls) controls.hidden = false;

    for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-preset]")) {
        button.addEventListener("click", () => {
            const key = button.dataset.preset as "morning" | "golden";
            const preset = SKY_PRESETS[key];
            if (!preset) return;
            const nextColor = computeProceduralSkySunColor(preset);
            sun.direction.set(-preset.sunDirection[0], -preset.sunDirection[1], -preset.sunDirection[2]);
            sun.diffuse = nextColor;
            sun.specular = nextColor;
            void updateProceduralSkyEnvironment(sky, preset);
        });
    }

    let elapsed = 0;
    onBeforeRender(scene, (deltaMs) => {
        elapsed += deltaMs / 1000;
        brassRing.rotation.y = elapsed * 0.45;
        brassRing.rotation.x = Math.sin(elapsed * 0.6) * 0.35;
    });

    startEngine(engine);

    window.addEventListener("beforeunload", () => {
        detachControls();
        stopEngine(engine);
        disposeVolumetricFog(fog);
        disposeScene(scene);
        disposeEngine(engine);
    });
}

void main();
