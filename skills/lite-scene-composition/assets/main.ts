import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createEngine,
    createGpuPicker,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    createSphere,
    createTransformNode,
    disposePicker,
    onBeforeRender,
    onSceneDispose,
    pickAsync,
    registerScene,
    startEngine,
} from "@babylonjs/lite";
import type { Mesh } from "@babylonjs/lite";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.03, g: 0.05, b: 0.1, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.6, 10, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    const detachCamera = attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1.2));

    const root = createTransformNode("carousel");
    const meshes: Mesh[] = [];
    const colors: [number, number, number, number][] = [
        [0.95, 0.25, 0.2, 1],
        [0.2, 0.75, 1, 1],
        [0.45, 0.95, 0.35, 1],
        [1, 0.75, 0.15, 1],
    ];

    for (let index = 0; index < colors.length; index++) {
        const angle = (index / colors.length) * Math.PI * 2;
        const mesh =
            index % 2 === 0
                ? createBox(engine, { width: 1.5, height: 1.5, depth: 1.5 })
                : createSphere(engine, { diameter: 1.7, segments: 24 });
        mesh.name = `selectable-${index}`;
        mesh.position.set(Math.cos(angle) * 3, 0, Math.sin(angle) * 3);
        mesh.material = createPbrMaterial({
            baseColorFactor: colors[index],
            metallicFactor: 0.15,
            roughnessFactor: 0.35,
        });
        root.children.push(mesh);
        meshes.push(mesh);
    }
    addToScene(scene, root);

    onBeforeRender(scene, (deltaMs) => {
        root.rotation.y += deltaMs * 0.00025;
    });

    const picker = createGpuPicker(scene);
    let selected: Mesh | null = null;
    const select = async (event: PointerEvent): Promise<void> => {
        const rect = canvas.getBoundingClientRect();
        const hit = await pickAsync(picker, event.clientX - rect.left, event.clientY - rect.top, {
            filter: (mesh) => meshes.includes(mesh),
        });
        if (selected) selected.scaling.set(1, 1, 1);
        const picked = hit.pickedMesh;
        selected = picked && "material" in picked && meshes.includes(picked) ? picked : null;
        if (selected) selected.scaling.set(1.35, 1.35, 1.35);
    };
    canvas.addEventListener("pointerdown", select);
    onSceneDispose(scene, () => {
        canvas.removeEventListener("pointerdown", select);
        detachCamera();
        disposePicker(picker);
    });

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);
