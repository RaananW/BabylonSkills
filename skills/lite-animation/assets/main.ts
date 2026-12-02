import {
    addAnimationTask,
    addToScene,
    attachControl,
    createAnimationManager,
    createAnimationTask,
    createArcRotateCamera,
    createBox,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createPropertyAnimationClip,
    createPropertyAnimationGroup,
    createSceneContext,
    createSphere,
    onBeforeRender,
    registerScene,
    startEngine,
    updateAnimationManager,
} from "@babylonjs/lite";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.04, g: 0.05, b: 0.1, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.5, 10, { x: 0, y: 1, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1.1));

    const box = createBox(engine, { size: 1.7 });
    box.position.x = -2;
    box.material = createPbrMaterial({
        baseColorFactor: [0.2, 0.7, 1, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.35,
    });
    addToScene(scene, box);

    const sphere = createSphere(engine, { diameter: 1.7, segments: 24 });
    sphere.position.x = 2;
    sphere.material = createPbrMaterial({
        baseColorFactor: [1, 0.35, 0.2, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.4,
    });
    addToScene(scene, sphere);

    const manager = createAnimationManager();
    const clip = createPropertyAnimationClip("box-bounce", [
        {
            path: "position.y",
            keys: [
                { time: 0, value: 0 },
                { time: 0.75, value: 2.2 },
                { time: 1.5, value: 0 },
            ],
        },
        {
            path: "rotation.y",
            keys: [
                { time: 0, value: 0 },
                { time: 1.5, value: Math.PI * 2 },
            ],
        },
    ]);
    createPropertyAnimationGroup(manager, box, clip, { loop: true });

    let phase = 0;
    addAnimationTask(
        manager,
        createAnimationTask((_owner, deltaMs) => {
            phase += deltaMs * 0.004;
            const scale = 1 + Math.sin(phase) * 0.25;
            sphere.scaling.set(scale, scale, scale);
        }),
    );

    onBeforeRender(scene, (deltaMs) => updateAnimationManager(manager, deltaMs));

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);
