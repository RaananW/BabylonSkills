import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createCylinder,
    createEngine,
    createGround,
    createHemisphericLight,
    createKeyboardInput,
    createPbrMaterial,
    createSceneContext,
    createSphere,
    disposeEngine,
    disposeKeyboardInput,
    disposeScene,
    enableArcRotateKeyboardControls,
    getViewMatrix,
    getViewProjectionMatrix,
    interpolateArcRotateCamera,
    isKeyboardKeyDown,
    onBeforeRender,
    projectWorldToScreenToRef,
    registerScene,
    resolveCameraViewport,
    setCameraLimits,
    startEngine,
    stopEngine,
    type ArcRotateInterpolationGoal,
    type ScreenProjectionResult,
} from "@babylonjs/lite";

export async function startApp(canvas: HTMLCanvasElement, pin: HTMLElement): Promise<{
    focus: (goal: ArcRotateInterpolationGoal) => Promise<void>;
    dispose: () => void;
}> {
    const engine = await createEngine(canvas, { maxDevicePixelRatio: Math.min(window.devicePixelRatio || 1, 2) });
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.07, g: 0.09, b: 0.13, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2.2, 1.1, 6.2, { x: 0, y: 0.8, z: 0 });
    camera.fov = 0.72;
    addToScene(scene, camera);

    enableArcRotateKeyboardControls();
    const detachControl = attachControl(camera, canvas, scene, { keyboard: true });
    const clearLimits = setCameraLimits(
        camera,
        {
            lowerBetaLimit: 0.15,
            upperBetaLimit: Math.PI / 2 - 0.05,
            lowerRadiusLimit: 2.5,
            upperRadiusLimit: 14,
        },
        scene,
    );

    addToScene(scene, createHemisphericLight([0.2, 1, 0.2], 1.1));

    const floor = createGround(engine, { width: 12, height: 12 });
    floor.material = createPbrMaterial({ baseColorFactor: [0.16, 0.18, 0.22, 1], metallicFactor: 0, roughnessFactor: 0.85 });
    addToScene(scene, floor);

    const base = createBox(engine, { width: 1.8, height: 0.8, depth: 1.4 });
    base.position.y = 0.4;
    base.material = createPbrMaterial({ baseColorFactor: [0.25, 0.52, 0.88, 1], metallicFactor: 0.15, roughnessFactor: 0.4 });
    addToScene(scene, base);

    const turret = createCylinder(engine, { diameter: 0.9, height: 0.7, tessellation: 32 });
    turret.position.y = 1.15;
    turret.material = createPbrMaterial({ baseColorFactor: [0.9, 0.58, 0.2, 1], metallicFactor: 0.5, roughnessFactor: 0.25 });
    addToScene(scene, turret);

    const dome = createSphere(engine, { diameter: 0.65, segments: 24 });
    dome.position.y = 1.7;
    dome.material = createPbrMaterial({ baseColorFactor: [0.85, 0.88, 0.92, 1], metallicFactor: 0.8, roughnessFactor: 0.2 });
    addToScene(scene, dome);

    const keyboard = createKeyboardInput(window);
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

    onBeforeRender(scene, (deltaMs) => {
        const dt = Math.min(deltaMs, 100) / 1000;
        if (isKeyboardKeyDown(keyboard, "KeyQ")) camera.alpha -= 1.2 * dt;
        if (isKeyboardKeyDown(keyboard, "KeyE")) camera.alpha += 1.2 * dt;

        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            const viewport = resolveCameraViewport(camera, canvas.width, canvas.height);
            projectWorldToScreenToRef(
                { x: 0, y: 2.15, z: 0 },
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

    await registerScene(scene);
    await startEngine(engine);

    let activeAbort: AbortController | null = null;
    const focus = async (goal: ArcRotateInterpolationGoal): Promise<void> => {
        activeAbort?.abort();
        const controller = new AbortController();
        activeAbort = controller;
        try {
            await interpolateArcRotateCamera(camera, scene, goal, controller.signal, { interpolationFactor: 0.12 });
        } catch {
            // Interrupted by user drag or newer focus request.
        } finally {
            if (activeAbort === controller) activeAbort = null;
        }
    };

    return {
        focus,
        dispose() {
            activeAbort?.abort();
            disposeKeyboardInput(keyboard);
            clearLimits();
            detachControl();
            stopEngine(engine);
            disposeScene(scene);
            disposeEngine(engine);
        },
    };
}

async function main(): Promise<void> {
    if (!("gpu" in navigator)) return;
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const pin = document.getElementById("pin") as HTMLElement;
    const app = await startApp(canvas, pin);
    document.getElementById("viewFront")?.addEventListener("click", () => void app.focus({ alpha: -Math.PI / 2, beta: 1.2, radius: 5.5, target: { x: 0, y: 0.8, z: 0 } }));
    document.getElementById("viewTop")?.addEventListener("click", () => void app.focus({ alpha: -Math.PI / 2, beta: 0.25, radius: 6.5, target: { x: 0, y: 0.8, z: 0 } }));
    document.getElementById("viewSide")?.addEventListener("click", () => void app.focus({ alpha: 0.2, beta: 1.15, radius: 5.2, target: { x: 0, y: 1.1, z: 0 } }));
}

main().catch(console.error);
