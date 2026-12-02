import {
    addToScene,
    attachControl,
    buildNodeParticleSet,
    buildNodeParticleSetWithEmitterProvider,
    createArcRotateCamera,
    createEngine,
    createGround,
    createHemisphericLight,
    createSceneContext,
    createSphere,
    createStandardMaterial,
    createTexture2DFromPixels,
    onBeforeRender,
    parseNodeParticleSource,
    registerNodeParticleSet,
    registerScene,
    startEngine,
    type EngineContext,
    type NodeParticleSet,
    type Texture2D,
} from "@babylonjs/lite";
import { createFountainGraph, ParticleBlendMode } from "./fountain-graph";

/** A white disc whose alpha falls off toward the edge: the particle sprite. */
function createSoftDotTexture(engine: EngineContext, size = 32): Texture2D {
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const dx = (x + 0.5) / size - 0.5;
            const dy = (y + 0.5) / size - 0.5;
            const alpha = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 2);
            const o = (y * size + x) * 4;
            pixels[o] = 255;
            pixels[o + 1] = 255;
            pixels[o + 2] = 255;
            pixels[o + 3] = Math.round(alpha * alpha * 255);
        }
    }
    return createTexture2DFromPixels(engine, pixels, size, size);
}

/** Every system needs a texture before it is registered. */
function useTexture(set: NodeParticleSet, texture: Texture2D): void {
    for (const system of set.systems) system.texture ??= texture;
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.02, g: 0.02, b: 0.05, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.6, 9, { x: 0, y: 1.2, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0, 1, 0], 0.8));

    const ground = createGround(engine, { width: 10, height: 10 });
    const groundMaterial = createStandardMaterial();
    groundMaterial.diffuseColor = [0.15, 0.16, 0.2];
    ground.material = groundMaterial;
    addToScene(scene, ground);

    const dot = createSoftDotTexture(engine);

    // A static fountain at the origin.
    const fountain = await buildNodeParticleSet(engine, scene, parseNodeParticleSource(createFountainGraph()), {
        emitter: { x: 0, y: 0, z: 0 },
    });
    useTexture(fountain, dot);
    registerNodeParticleSet(scene, fountain);

    // A second fountain that follows a moving mesh: the provider is sampled every simulation step.
    const orb = createSphere(engine, { diameter: 0.3, segments: 16 });
    const orbMaterial = createStandardMaterial();
    orbMaterial.emissiveColor = [0.2, 0.5, 1];
    orb.material = orbMaterial;
    addToScene(scene, orb);
    const trail = await buildNodeParticleSetWithEmitterProvider(
        engine,
        scene,
        parseNodeParticleSource(createFountainGraph({ capacity: 600, emitRate: 120, blendMode: ParticleBlendMode.Add })),
        () => orb.worldMatrix,
    );
    useTexture(trail, dot);
    registerNodeParticleSet(scene, trail);

    let t = 0;
    onBeforeRender(scene, (deltaMs) => {
        t += deltaMs / 1000;
        orb.position.set(Math.cos(t) * 3, 0.5, Math.sin(t) * 3);
    });

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);
