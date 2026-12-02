/**
 * Immersive VR with Babylon Lite: feature detection, an "Enter VR" button, controller pointer,
 * controller models, hand tracking, teleportation and a squeeze-to-grab interaction.
 *
 * Babylon Lite renders XR through the draft WebXR/WebGPU binding (`XRGPUBinding`). Browsers that
 * don't implement it report "not supported" and the page keeps rendering normally on the canvas.
 * Expects a page with `<canvas id="renderCanvas">`; the button is created here.
 */
import {
    addToScene,
    attachControl,
    controllerModels,
    createArcRotateCamera,
    createBox,
    createEngine,
    createHemisphericLight,
    createSceneContext,
    createStandardMaterial,
    enableXrCompatibleAdapter,
    enterXr,
    exitXr,
    handTracking,
    isWebGpuXrSupported,
    isWebXrPresent,
    isXrSessionSupported,
    markMaterialUboDirty,
    pointerSelection,
    readXrController,
    registerScene,
    startEngine,
    teleportation,
    type Mesh,
    type SceneContext,
    type StandardMaterialProps,
    type XrSessionContext,
} from "@babylonjs/lite";

const GRAB_RADIUS = 0.25;

interface Cube {
    mesh: Mesh;
    material: StandardMaterialProps;
}

function setHighlight(cubes: readonly Cube[], mesh: Mesh, on: boolean): void {
    const cube = cubes.find((c) => c.mesh === mesh);
    if (!cube) return;
    cube.material.emissiveColor = on ? [0.35, 0.3, 0.05] : [0, 0, 0];
    markMaterialUboDirty(cube.material); // runtime color changes need this
}

function buildScene(scene: SceneContext): { floor: Mesh; cubes: Cube[] } {
    const engine = scene.surface.engine;
    addToScene(scene, createHemisphericLight([0, 1, 0], 1));

    // WebXR "local-floor" puts the origin on the floor under the user. In Lite's default
    // left-handed world the user starts facing +Z, with +Y up, and units are meters.
    const floor = createBox(engine, { width: 12, height: 0.02, depth: 12 });
    floor.position.set(0, -0.01, 0);
    const floorMaterial = createStandardMaterial();
    floorMaterial.diffuseColor = [0.22, 0.24, 0.3];
    floor.material = floorMaterial;
    addToScene(scene, floor);

    const cubes: Cube[] = [];
    for (let i = 0; i < 5; i++) {
        const mesh = createBox(engine, { size: 0.16 });
        const material = createStandardMaterial();
        material.diffuseColor = [0.3 + i * 0.12, 0.5, 0.9 - i * 0.1];
        mesh.material = material;
        const angle = (i / 4 - 0.5) * 1.2;
        mesh.position.set(Math.sin(angle) * 0.6, 1.1, Math.cos(angle) * 0.6);
        addToScene(scene, mesh);
        cubes.push({ mesh, material });
    }
    return { floor, cubes };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;

    // Must run before createEngine: WebGPU can't make an existing device XR-compatible later.
    enableXrCompatibleAdapter();
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);

    // The canvas view (before and after the session) uses a normal camera.
    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.4, 3, { x: 0, y: 1.1, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);

    const { floor, cubes } = buildScene(scene);
    await registerScene(scene); // enterXr needs a registered scene
    await startEngine(engine);

    const button = document.createElement("button");
    button.textContent = "Enter VR";
    button.disabled = true;
    button.style.cssText = "position:absolute;left:16px;bottom:16px;padding:8px 16px";
    document.body.append(button);

    // Check support up front so the click handler can call enterXr immediately.
    if (!(await isXrSessionSupported("immersive-vr"))) {
        button.textContent = !isWebXrPresent() ? "WebXR not available" : !isWebGpuXrSupported() ? "WebGPU XR not supported" : "VR not supported";
        return;
    }
    button.disabled = false;

    let session: XrSessionContext | null = null;
    const held = new Map<XRInputSource, Cube>();

    button.addEventListener("click", () => {
        if (session) {
            void exitXr(session);
            return;
        }
        // Called synchronously from the click so the browser sees the user gesture.
        enterXr(scene, {
            mode: "immersive-vr",
            features: [
                pointerSelection({
                    predicate: (mesh) => mesh !== floor,
                    onHoverStart: (mesh) => setHighlight(cubes, mesh, true),
                    onHoverEnd: (mesh) => setHighlight(cubes, mesh, false),
                    onSelect: (mesh) => console.log("selected", mesh.name),
                }),
                controllerModels(),
                handTracking({ handMeshes: false }),
                teleportation({ floorMeshes: [floor] }),
            ],
            onFrame: (ctx) => {
                for (const input of ctx.input?.inputSources ?? []) {
                    // Squeeze near a cube to carry it with the controller grip.
                    if (!input.squeezing || !input.gripTracked) {
                        held.delete(input.source);
                        continue;
                    }
                    const gx = input.gripMatrix[12]!;
                    const gy = input.gripMatrix[13]!;
                    const gz = input.gripMatrix[14]!;
                    let cube = held.get(input.source);
                    if (!cube) {
                        cube = cubes.find((c) => Math.hypot(c.mesh.position.x - gx, c.mesh.position.y - gy, c.mesh.position.z - gz) < GRAB_RADIUS);
                        if (cube) held.set(input.source, cube);
                    }
                    cube?.mesh.position.set(gx, gy, gz);

                    const pad = readXrController(input);
                    if (pad?.buttonA?.pressed) console.log(`${pad.handedness} A/X pressed`);
                }
            },
            onEnd: () => {
                session = null;
                held.clear();
                button.textContent = "Enter VR";
            },
        })
            .then((ctx) => {
                session = ctx;
                button.textContent = "Exit VR";
            })
            .catch((error: unknown) => {
                console.error("Could not start the XR session", error);
            });
    });
}

main().catch(console.error);
