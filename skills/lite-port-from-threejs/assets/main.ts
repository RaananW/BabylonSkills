// The three.js scene from SKILL.md, ported to Babylon Lite. Procedural content only.
// Build with the `babylon-lite-rh` resolve condition so coordinates match three.js exactly; this scene
// has no custom index buffers, so in the default left-handed build it renders as a mirror image.
import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createDirectionalLight,
    createEngine,
    createGround,
    createHemisphericLight,
    createPbrMaterial,
    createPcfDirectionalShadowGenerator,
    createSceneContext,
    createTorusKnot,
    onBeforeRender,
    registerSceneWithShadowSupport,
    setShadowTaskCasterMeshes,
    srgbByteToLinear,
    startEngine,
    type ArcRotateCamera,
    type Vec3,
} from "@babylonjs/lite";

/** three.js stores `new Color(0xrrggbb)` as linear RGB; Lite lights and PBR materials take linear RGB too. */
function hexToLinear(hex: number): [number, number, number] {
    return [srgbByteToLinear((hex >> 16) & 255), srgbByteToLinear((hex >> 8) & 255), srgbByteToLinear(hex & 255)];
}

function hexToLinearRgba(hex: number, alpha = 1): [number, number, number, number] {
    return [...hexToLinear(hex), alpha];
}

/** OrbitControls setup (camera.position + controls.target) as an arc-rotate camera. */
function createOrbitCamera(position: Vec3, target: Vec3): ArcRotateCamera {
    const dx = position.x - target.x;
    const dy = position.y - target.y;
    const dz = position.z - target.z;
    const radius = Math.hypot(dx, dy, dz);
    return createArcRotateCamera(Math.atan2(dz, dx), Math.acos(dy / radius), radius, target);
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement; // sized with CSS
    if (!("gpu" in navigator)) {
        document.body.textContent = "This page needs a browser with WebGPU.";
        return;
    }
    const engine = await createEngine(canvas); // 4x MSAA by default; sizes the canvas every frame
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0x10 / 255, g: 0x18 / 255, b: 0x20 / 255, a: 1 }; // display values, not linear

    const camera = createOrbitCamera({ x: 6, y: 5, z: 8 }, { x: 0, y: 1, z: 0 });
    camera.fov = (50 * Math.PI) / 180; // three.js uses degrees
    camera.nearPlane = 0.1;
    camera.farPlane = 100;
    addToScene(scene, camera);
    attachControl(camera, canvas, scene); // damping is on by default (camera.inertia)

    const sky = createHemisphericLight([0, 1, 0], 1);
    sky.diffuseColor = hexToLinear(0xbfd8ff);
    sky.groundColor = hexToLinear(0x404030);
    addToScene(scene, sky);

    // three.js lights shine from position toward target (the origin here).
    const sun = createDirectionalLight([-5, -10, -4], 1); // three.js intensities aren't Lite units: tune by eye
    sun.position.set(5, 10, 4);
    addToScene(scene, sun);

    const ground = createGround(engine, { width: 20, height: 20 }); // a PlaneGeometry laid flat
    ground.material = createPbrMaterial({ baseColorFactor: hexToLinearRgba(0x556655) });
    ground.receiveShadows = true;
    addToScene(scene, ground);

    const knot = createTorusKnot(engine, { radius: 0.8, tube: 0.25, tubularSegments: 128, radialSegments: 16 });
    knot.material = createPbrMaterial({
        baseColorFactor: hexToLinearRgba(0xff7a1a),
        metallicFactor: 0.3,
        roughnessFactor: 0.35,
    });
    knot.position.y = 1.5;
    addToScene(scene, knot);

    const shadows = createPcfDirectionalShadowGenerator(engine, sun);
    sun.shadowGenerator = shadows;
    setShadowTaskCasterMeshes(shadows, [knot]);

    onBeforeRender(scene, (deltaMs) => {
        knot.rotation.y += deltaMs / 1000; // three.js Clock deltas are seconds
    });

    await registerSceneWithShadowSupport(scene);
    await startEngine(engine);
}

main().catch(async (error: unknown) => {
    const { decodeError } = await import("@babylonjs/lite");
    console.error(decodeError(error));
});
