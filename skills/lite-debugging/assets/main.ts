import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    disposeEngine,
    disposeScene,
    enableDeviceLostSceneRecovery,
    onEngineDeviceLost,
    onEngineGpuError,
    registerScene,
    startEngine,
    stopEngine,
} from "@babylonjs/lite";

export async function startDebuggableScene(canvas: HTMLCanvasElement): Promise<() => void> {
    const engine = await createEngine(canvas);
    const stopGpuErrors = onEngineGpuError(engine, (error) => {
        console.error("WebGPU error:", error.message, error);
    });
    const stopDeviceLoss = onEngineDeviceLost(engine, (info) => {
        console.error("WebGPU device lost:", info.reason, info.message);
    });
    const recovery = enableDeviceLostSceneRecovery(engine, {
        onRecovered: () => console.info("Babylon Lite recovered the scene"),
        onRecoveryFailed: (error) => console.error("Scene recovery failed", error),
    });

    const scene = createSceneContext(engine);
    scene.name = "debug-scene";

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.5, 4, { x: 0, y: 0, z: 0 });
    camera.name = "debug-camera";
    addToScene(scene, camera);
    const detachControl = attachControl(camera, canvas, scene);

    addToScene(scene, createHemisphericLight([0, 1, 0], 1));
    const box = createBox(engine, { size: 1.5 });
    box.name = "debug-box";
    box.material = createPbrMaterial({
        baseColorFactor: [0.15, 0.55, 0.95, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.45,
    });
    addToScene(scene, box);

    await registerScene(scene);
    await startEngine(engine);
    console.info("Scene started", {
        camera: scene.camera?.name,
        meshes: scene.meshes.map((mesh) => mesh.name),
        lights: scene.lights.length,
        drawCalls: engine.drawCallCount,
    });

    return () => {
        detachControl();
        recovery.disable();
        stopGpuErrors();
        stopDeviceLoss();
        stopEngine(engine);
        disposeScene(scene);
        disposeEngine(engine);
    };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    if (!("gpu" in navigator)) {
        throw new Error("WebGPU is unavailable");
    }
    try {
        await startDebuggableScene(canvas);
    } catch (error) {
        const { decodeError } = await import("@babylonjs/lite");
        console.error(decodeError(error));
    }
}

main().catch(console.error);
