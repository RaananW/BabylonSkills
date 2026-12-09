import {
    AcesToneMapping,
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createCylinder,
    createDirectionalLight,
    createEngine,
    createGround,
    createHemisphericLight,
    createHtmlTexture,
    createPbrMaterial,
    createPcfDirectionalShadowGenerator,
    createPlane,
    createSceneContext,
    disposeEngine,
    disposeHtmlTexture,
    disposeScene,
    isHtmlInCanvasSupported,
    loadProceduralSkyEnvironment,
    onBeforeRender,
    registerSceneWithShadowSupport,
    requestHtmlTextureUpdate,
    setPbrEmissive,
    setShadowTaskCasterMeshes,
    startEngine,
    stopEngine,
    whenHtmlTextureReady,
} from "@babylonjs/lite";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const panelEl = document.getElementById("telemetryPanel") as HTMLElement;
    if (!("gpu" in navigator)) return;

    const engine = await createEngine(canvas, { msaaSamples: 4 });
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.04, g: 0.07, b: 0.13, a: 1 };
    scene.imageProcessing = {
        exposure: 1.05,
        contrast: 1.06,
        toneMappingEnabled: true,
        toneMapping: AcesToneMapping,
    };

    const camera = createArcRotateCamera(-Math.PI / 2 + 0.34, 1.32, 4.7, { x: 0, y: 1.32, z: 0 });
    camera.lowerRadiusLimit = 2.5;
    camera.upperRadiusLimit = 10;
    camera.upperBetaLimit = Math.PI / 2 - 0.05;
    addToScene(scene, camera);
    const detachControls = attachControl(camera, canvas);

    await loadProceduralSkyEnvironment(scene, {
        sunDirection: [0.45, 0.72, -0.52],
        luminance: 0.9,
        turbidity: 4.0,
        rayleigh: 1.8,
        mieCoefficient: 0.005,
        mieDirectionalG: 0.8,
    });

    const key = createDirectionalLight([-0.45, -0.78, 0.45], 2.2);
    key.diffuse = [1, 0.96, 0.9];
    key.position.set(4, 7, -4);
    addToScene(scene, key);

    const fill = createHemisphericLight([0, 1, 0], 0.45);
    fill.diffuseColor = [0.55, 0.72, 0.95];
    fill.groundColor = [0.08, 0.1, 0.15];
    addToScene(scene, fill);

    const floor = createGround(engine, { width: 16, height: 16 });
    floor.material = createPbrMaterial({
        baseColorFactor: [0.12, 0.15, 0.21, 1],
        roughnessFactor: 0.78,
        metallicFactor: 0.08,
    });
    floor.receiveShadows = true;
    addToScene(scene, floor);

    const metalMat = createPbrMaterial({
        baseColorFactor: [0.16, 0.2, 0.27, 1],
        roughnessFactor: 0.26,
        metallicFactor: 0.85,
    });
    const accentMat = createPbrMaterial({
        baseColorFactor: [0.15, 0.7, 0.95, 1],
        roughnessFactor: 0.35,
        metallicFactor: 0.2,
    });
    setPbrEmissive(accentMat, [0.18, 0.75, 1.0]);

    const base = createCylinder(engine, { height: 0.14, diameter: 2.2, tessellation: 36 });
    base.material = metalMat;
    base.position.set(0, 0.07, 0);
    base.receiveShadows = true;
    addToScene(scene, base);

    const pillar = createBox(engine, { width: 0.42, height: 1.05, depth: 0.26 });
    pillar.material = metalMat;
    pillar.position.set(0, 0.62, 0.08);
    addToScene(scene, pillar);

    const bezel = createBox(engine, { width: 2.74, height: 1.76, depth: 0.12 });
    bezel.material = metalMat;
    bezel.position.set(0, 1.48, 0);
    bezel.rotation.set(0.08, 0, 0);
    bezel.receiveShadows = true;
    addToScene(scene, bezel);

    const statusBar = createBox(engine, { width: 2.5, height: 0.04, depth: 0.04 });
    statusBar.material = accentMat;
    statusBar.position.set(0, 0.56, -0.06);
    addToScene(scene, statusBar);

    // Live HTML-in-Canvas texture mapped onto the 16:10 display plane (-Z facing toward camera)
    const htmlTex = createHtmlTexture(engine, panelEl, {
        width: 768,
        height: 480,
        autoUpdate: true,
        useSvgFallback: true,
    });

    const screenMat = createPbrMaterial({
        baseColorFactor: [0.06, 0.08, 0.12, 1],
        baseColorTexture: htmlTex,
        emissiveTexture: htmlTex,
        roughnessFactor: 0.22,
        metallicFactor: 0.04,
    });
    setPbrEmissive(screenMat, [0.95, 0.95, 0.95]);

    const screen = createPlane(engine, { width: 2.56, height: 1.6 });
    screen.material = screenMat;
    screen.position.set(0, 1.48, -0.068);
    screen.rotation.set(0.08, 0, 0);
    addToScene(scene, screen);

    const shadow = createPcfDirectionalShadowGenerator(engine, key, { mapSize: 1024 });
    key.shadowGenerator = shadow;
    setShadowTaskCasterMeshes(shadow, [base, pillar, bezel]);

    await registerSceneWithShadowSupport(scene);
    await whenHtmlTextureReady(htmlTex);

    const native = isHtmlInCanvasSupported(engine);
    const badge = panelEl.querySelector("[data-mode-badge]");
    if (badge) badge.textContent = native ? "NATIVE HTML-IN-CANVAS" : "SVG FALLBACK";
    if (!native) requestHtmlTextureUpdate(engine, htmlTex);

    const powerEl = panelEl.querySelector("[data-power]");
    const barEl = panelEl.querySelector("[data-bar]") as HTMLElement | null;
    let elapsed = 0;
    let lastTick = 0;

    onBeforeRender(scene, (deltaMs) => {
        elapsed += deltaMs / 1000;
        // Refresh telemetry twice per second to demonstrate live DOM-to-texture updates.
        if (elapsed - lastTick >= 0.5) {
            lastTick = elapsed;
            const mw = 92 + Math.sin(elapsed * 1.2) * 4.5;
            if (powerEl) powerEl.textContent = `${mw.toFixed(1)} MW`;
            if (barEl) barEl.style.width = `${Math.round(70 + Math.sin(elapsed * 1.2) * 18)}%`;
            if (!native) requestHtmlTextureUpdate(engine, htmlTex);
        }
    });

    startEngine(engine);

    const dispose = () => {
        stopEngine(engine);
        detachControls();
        disposeHtmlTexture(htmlTex);
        disposeScene(scene);
        disposeEngine(engine);
    };
    window.addEventListener("pagehide", dispose, { once: true });
}

void main();
