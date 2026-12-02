import {
    addToScene,
    attachControl,
    composeMat4,
    createArcRotateCamera,
    createBox,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    enableThinInstanceGpuCulling,
    isGpuTimingSupported,
    onBeforeRender,
    registerScene,
    setGpuTimingEnabled,
    setThinInstances,
    startEngine,
} from "@babylonjs/lite";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const stats = document.getElementById("stats") as HTMLDivElement;
    const engine = await createEngine(canvas, { maxDevicePixelRatio: 2 });
    const scene = createSceneContext(engine);

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.8, 48, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1.35));

    const box = createBox(engine, { size: 0.7 });
    box.material = createPbrMaterial({
        baseColorFactor: [0.1, 0.55, 0.95, 1],
        metallicFactor: 0.15,
        roughnessFactor: 0.45,
    });

    const side = 50;
    const count = side * side;
    const matrices = new Float32Array(count * 16);
    for (let z = 0; z < side; z++) {
        for (let x = 0; x < side; x++) {
            const index = z * side + x;
            const y = Math.sin(x * 0.35) * Math.cos(z * 0.35) * 0.8;
            matrices.set(composeMat4(x - side / 2, y, z - side / 2, 0, 0, 0, 1, 1, 1, 1), index * 16);
        }
    }
    setThinInstances(box, matrices, count);
    enableThinInstanceGpuCulling(box);
    addToScene(scene, box);

    if (isGpuTimingSupported(engine)) {
        setGpuTimingEnabled(engine, true);
    }
    onBeforeRender(scene, () => {
        stats.textContent = `draw calls: ${engine.drawCallCount} | GPU: ${engine.gpuFrameTimeMs.toFixed(2)} ms`;
    });

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);

