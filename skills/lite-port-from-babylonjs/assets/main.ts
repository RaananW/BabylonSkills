// The Babylon.js scene from SKILL.md, ported to Babylon Lite. Procedural content only.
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
    createSphere,
    createStandardMaterial,
    onBeforeRender,
    registerSceneWithShadowSupport,
    setCameraLimits,
    setShadowTaskCasterMeshes,
    setThinInstances,
    startEngine,
    type SceneNode,
} from "@babylonjs/lite";

/** Same result as Babylon.js `node.rotation.set(x, y, z)` (yaw Y, pitch X, roll Z). */
function setBabylonRotation(node: SceneNode, x: number, y: number, z: number): void {
    const sx = Math.sin(x / 2), cx = Math.cos(x / 2);
    const sy = Math.sin(y / 2), cy = Math.cos(y / 2);
    const sz = Math.sin(z / 2), cz = Math.cos(z / 2);
    node.rotationQuaternion.set(
        cy * sx * cz + sy * cx * sz,
        sy * cx * cz - cy * sx * sz,
        cy * cx * sz - sy * sx * cz,
        cy * cx * cz + sy * sx * sz,
    );
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    if (!("gpu" in navigator)) {
        document.body.textContent = "This page needs a browser with WebGPU.";
        return;
    }
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.05, g: 0.06, b: 0.1, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, 1.1, 14, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    setCameraLimits(camera, { lowerRadiusLimit: 4 });

    addToScene(scene, createHemisphericLight([0, 1, 0], 0.4));
    const sun = createDirectionalLight([-1, -2, -1]);
    sun.position.set(10, 20, 10);
    addToScene(scene, sun);

    const ground = createGround(engine, { width: 20, height: 20 });
    const groundMaterial = createStandardMaterial();
    groundMaterial.diffuseColor = [0.45, 0.5, 0.45];
    ground.material = groundMaterial;
    ground.receiveShadows = true;
    addToScene(scene, ground);

    const orange = createPbrMaterial({ baseColorFactor: [0.9, 0.3, 0.1, 1], metallicFactor: 0.1, roughnessFactor: 0.4 });

    // Babylon.js: MeshBuilder.CreateBox + thinInstanceSetBuffer("matrix", matrices, 16)
    const posts = createBox(engine, { width: 0.4, height: 1, depth: 0.4 });
    posts.material = orange;
    const matrices = new Float32Array(25 * 16);
    for (let i = 0; i < 25; i++) {
        const m = i * 16;
        matrices[m] = matrices[m + 5] = matrices[m + 10] = matrices[m + 15] = 1;
        matrices[m + 12] = (i % 5) * 3 - 6;
        matrices[m + 13] = 0.5;
        matrices[m + 14] = Math.floor(i / 5) * 3 - 6;
    }
    setThinInstances(posts, matrices, 25);
    addToScene(scene, posts);

    // Babylon.js: tilted.rotation = new Vector3(0.4, 0.8, 0.2), a multi-axis Euler rotation.
    const tilted = createBox(engine, { size: 1.2 });
    tilted.material = orange;
    tilted.position.set(4, 3, 0);
    setBabylonRotation(tilted, 0.4, 0.8, 0.2);
    addToScene(scene, tilted);

    const ball = createSphere(engine, { diameter: 2, segments: 32 });
    ball.material = orange;
    addToScene(scene, ball);

    const shadows = createPcfDirectionalShadowGenerator(engine, sun, { mapSize: 1024 });
    sun.shadowGenerator = shadows;
    setShadowTaskCasterMeshes(shadows, [ball, posts, tilted]);

    let time = 0;
    onBeforeRender(scene, (deltaMs) => {
        time += deltaMs;
        ball.position.y = 3 + Math.sin(time * 0.002);
    });

    await registerSceneWithShadowSupport(scene);
    await startEngine(engine);
}

main().catch(async (error: unknown) => {
    // Lite errors are numeric codes; load the message table only when something failed.
    const { decodeError } = await import("@babylonjs/lite");
    console.error(decodeError(error));
});
