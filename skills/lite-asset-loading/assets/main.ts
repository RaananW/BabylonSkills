import {
    addToScene,
    attachControl,
    createBox,
    createDefaultCamera,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    disposeScene,
    exportSceneAsGlb,
    loadGltf,
    registerScene,
    startEngine,
} from "@babylonjs/lite";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);

    const sourceScene = createSceneContext(engine);
    const sourceBox = createBox(engine, { size: 1.8 });
    sourceBox.material = createPbrMaterial({
        baseColorFactor: [0.08, 0.45, 0.95, 1],
        metallicFactor: 0.3,
        roughnessFactor: 0.25,
    });
    addToScene(sourceScene, sourceBox);
    const glb = await exportSceneAsGlb(sourceScene);
    disposeScene(sourceScene);

    const scene = createSceneContext(engine);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1.5));
    addToScene(scene, await loadGltf(engine, glb));
    const camera = createDefaultCamera(scene);
    attachControl(camera, canvas, scene);

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);

