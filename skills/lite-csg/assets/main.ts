// Constructive solid geometry with procedural inputs only (no network assets).
// Left: Manifold-backed CSG2, a box minus a sphere with a separate material on the carved surface.
// Right: the synchronous BSP CSG, the intersection of the same box and sphere.
import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createCsg2FromMesh,
    createCsgFromMesh,
    createEngine,
    createHemisphericLight,
    createMeshesFromCsg2,
    createMeshFromCsg,
    createPbrMaterial,
    createSceneContext,
    createSphere,
    csg2Subtract,
    csgIntersect,
    disposeCsg2,
    disposeMeshGpu,
    getMeshGeometry,
    initializeCsg2Async,
    registerScene,
    startEngine,
    updateMeshGeometry,
    type Csg2Solid,
    type EngineContext,
    type Mesh,
} from "@babylonjs/lite";

const BODY_SLOT = 0;
const CUTTER_SLOT = 1;

/** CSG2 keeps the subtracted solid's normals, so its carved faces would shade inside out. */
function flipNormals(engine: EngineContext, mesh: Mesh): void {
    const geometry = getMeshGeometry(mesh);
    if (!geometry) return;
    for (let i = 0; i < geometry.normals.length; i++) geometry.normals[i] = -geometry.normals[i]!;
    updateMeshGeometry(engine, mesh, geometry.positions, geometry.normals, geometry.indices, geometry.uvs);
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    // Starts the lazy Manifold chunk download early; it ships inside @babylonjs/lite.
    const csg2Ready = initializeCsg2Async();
    const scene = createSceneContext(engine);

    const camera = createArcRotateCamera(-Math.PI / 2.6, Math.PI / 3, 7, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0.3, 1, -0.4], 1.3));

    const bodyMaterial = createPbrMaterial({ baseColorFactor: [0.2, 0.5, 0.9, 1], metallicFactor: 0.1, roughnessFactor: 0.4 });
    const cutMaterial = createPbrMaterial({ baseColorFactor: [0.95, 0.55, 0.15, 1], metallicFactor: 0, roughnessFactor: 0.6 });

    // Source meshes only provide CPU geometry and their world transform; they are never added to the scene.
    const box = createBox(engine, { size: 2 });
    const sphere = createSphere(engine, { diameter: 2.6, segments: 48 });

    await csg2Ready;
    const solids: Csg2Solid[] = [];
    let carved: Mesh[];
    try {
        const boxSolid = createCsg2FromMesh(box, BODY_SLOT);
        solids.push(boxSolid);
        const sphereSolid = createCsg2FromMesh(sphere, CUTTER_SLOT);
        solids.push(sphereSolid);
        const result = csg2Subtract(boxSolid, sphereSolid);
        solids.push(result);
        carved = createMeshesFromCsg2(engine, result, [bodyMaterial, cutMaterial], "carved");
    } finally {
        solids.forEach(disposeCsg2); // CSG2 solids hold WASM memory until disposed.
    }
    for (const mesh of carved) {
        if (mesh.name.endsWith(`_sub${CUTTER_SLOT}`)) flipNormals(engine, mesh);
        mesh.position.x = -1.6;
        addToScene(scene, mesh);
    }

    // BSP CSG recurses per polygon split; dense inputs overflow the browser stack, so keep them low-poly.
    const lowPolySphere = createSphere(engine, { diameter: 2.6, segments: 12 });
    const rounded = createMeshFromCsg(engine, csgIntersect(createCsgFromMesh(box), createCsgFromMesh(lowPolySphere)), "rounded");
    disposeMeshGpu(lowPolySphere);
    rounded.material = bodyMaterial;
    rounded.position.x = 1.6;
    addToScene(scene, rounded);

    disposeMeshGpu(box);
    disposeMeshGpu(sphere);

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);
