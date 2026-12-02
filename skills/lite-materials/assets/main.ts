import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    createSphere,
    createStandardMaterial,
    createTexture2DFromPixels,
    onBeforeRender,
    registerScene,
    setPbrClearCoat,
    startEngine,
} from "@babylonjs/lite";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.4, 8, { x: 0, y: 0.5, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1.4));

    const pixels = new Uint8Array([
        240, 80, 40, 255, 255, 210, 60, 255,
        255, 210, 60, 255, 240, 80, 40, 255,
    ]);
    const checker = createTexture2DFromPixels(engine, pixels, 2, 2, {
        minFilter: "nearest",
        magFilter: "nearest",
        srgb: true,
    });

    const sphere = createSphere(engine, { diameter: 2.4, segments: 48 });
    sphere.position.set(-1.6, 0.4, 0);
    sphere.material = createPbrMaterial({
        baseColorTexture: checker,
        metallicFactor: 0.65,
        roughnessFactor: 0.2,
    });
    setPbrClearCoat(sphere.material, { isEnabled: true, intensity: 1, roughness: 0.08 });
    addToScene(scene, sphere);

    const box = createBox(engine, { size: 2 });
    box.position.set(1.6, 0.4, 0);
    const standard = createStandardMaterial();
    standard.diffuseTexture = checker;
    standard.diffuseColor = [0.35, 0.65, 1];
    standard.specularColor = [0.15, 0.15, 0.15];
    standard.specularPower = 24;
    box.material = standard;
    addToScene(scene, box);

    onBeforeRender(scene, (deltaMs) => {
        sphere.rotation.y += deltaMs * 0.0004;
        box.rotation.y -= deltaMs * 0.00035;
    });

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);

