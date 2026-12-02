import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createDirectionalLight,
    createEngine,
    createGround,
    createHemisphericLight,
    createPbrMaterial,
    createPcfDirectionalShadowGenerator,
    createSceneContext,
    onBeforeRender,
    registerSceneWithShadowSupport,
    setShadowTaskCasterMeshes,
    startEngine,
} from "@babylonjs/lite";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.04, g: 0.06, b: 0.11, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 3, 13, { x: 0, y: 1.5, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);

    addToScene(scene, createHemisphericLight([0, 1, 0], 0.35));
    const sun = createDirectionalLight([-1, -2, -1], 1.8);
    sun.position.set(8, 12, 8);
    addToScene(scene, sun);

    const box = createBox(engine, { size: 2 });
    box.position.y = 1.5;
    box.material = createPbrMaterial({
        baseColorFactor: [0.9, 0.25, 0.12, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.35,
    });
    addToScene(scene, box);

    const ground = createGround(engine, { width: 20, height: 20 });
    ground.material = createPbrMaterial({
        baseColorFactor: [0.65, 0.7, 0.75, 1],
        metallicFactor: 0,
        roughnessFactor: 0.8,
    });
    ground.receiveShadows = true;
    addToScene(scene, ground);

    const shadow = createPcfDirectionalShadowGenerator(engine, sun, { mapSize: 1024 });
    sun.shadowGenerator = shadow;
    setShadowTaskCasterMeshes(shadow, [box]);

    onBeforeRender(scene, (deltaMs) => {
        box.rotation.y += deltaMs * 0.0007;
        box.rotation.x += deltaMs * 0.00025;
    });

    await registerSceneWithShadowSupport(scene);
    await startEngine(engine);
}

main().catch(console.error);
