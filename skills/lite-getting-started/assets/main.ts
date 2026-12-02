import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    createSphere,
    disposeEngine,
    disposeScene,
    onBeforeRender,
    registerScene,
    startEngine,
    stopEngine,
} from "@babylonjs/lite";

/** Starts a minimal Babylon Lite scene and returns a function that tears it down. */
export async function startApp(canvas: HTMLCanvasElement): Promise<() => void> {
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.5, 4, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    const detachControl = attachControl(camera, canvas, scene);

    addToScene(scene, createHemisphericLight([0, 1, 0], 1.0));

    const sphere = createSphere(engine, { diameter: 2, segments: 32 });
    sphere.material = createPbrMaterial({ baseColorFactor: [0.9, 0.1, 0.1, 1], metallicFactor: 0.1, roughnessFactor: 0.4 });
    addToScene(scene, sphere);

    onBeforeRender(scene, (deltaMs) => {
        sphere.rotation.y += deltaMs * 0.001;
    });

    await registerScene(scene);
    await startEngine(engine);

    return () => {
        detachControl();
        stopEngine(engine);
        disposeScene(scene);
        disposeEngine(engine);
    };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    if (!("gpu" in navigator)) {
        showMessage("This page needs a browser with WebGPU (Chrome or Edge 113+, or recent Firefox or Safari).");
        return;
    }
    try {
        await startApp(canvas);
    } catch (error) {
        // Lite errors are codes like "#70" (70 = no GPU adapter). Load the message table only when needed.
        const { decodeError } = await import("@babylonjs/lite");
        console.error(decodeError(error));
        showMessage("Could not start WebGPU on this device.");
    }
}

function showMessage(text: string): void {
    const message = document.createElement("p");
    message.textContent = text;
    document.body.append(message);
}

main().catch(console.error);
