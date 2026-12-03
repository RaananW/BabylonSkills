import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine } from "@babylonjs/core/Engines/engine";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
// Registers the thin-instance methods. Without it, thinInstanceSetBuffer is a silent no-op stub.
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { SnapshotRenderingHelper } from "@babylonjs/core/Misc/snapshotRenderingHelper";
import { Scene } from "@babylonjs/core/scene";

const GRID = 128; // 128 x 128 = 16,384 instances in one draw call
const SPACING = 1.5;

/** WebGPU when the browser has an adapter, WebGL2 otherwise. */
async function createBabylonEngine(canvas: HTMLCanvasElement): Promise<AbstractEngine> {
    if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
        await engine.initAsync();
        return engine;
    }
    return new Engine(canvas, true, { adaptToDeviceRatio: true });
}

/** Fills one matrix and one RGBA color per instance. */
function buildInstanceData(): { matrices: Float32Array; colors: Float32Array } {
    const count = GRID * GRID;
    const matrices = new Float32Array(count * 16);
    const colors = new Float32Array(count * 4);
    const matrix = new Matrix();
    const scale = new Vector3();
    const position = new Vector3();
    const rotation = Quaternion.Identity();
    const color = new Color3();
    const half = ((GRID - 1) * SPACING) / 2;

    for (let row = 0; row < GRID; row++) {
        for (let column = 0; column < GRID; column++) {
            const i = row * GRID + column;
            const x = column * SPACING - half;
            const z = row * SPACING - half;
            const height = 1 + 4 * (0.5 + 0.5 * Math.sin(x * 0.11) * Math.cos(z * 0.09));
            scale.set(1, height, 1);
            position.set(x, height / 2, z);
            Matrix.ComposeToRef(scale, rotation, position, matrix);
            matrix.copyToArray(matrices, i * 16);

            Color3.HSVtoRGBToRef(200 + height * 30, 0.65, 0.95, color);
            colors.set([color.r, color.g, color.b, 1], i * 4);
        }
    }
    return { matrices, colors };
}

/** Renders a static thin-instance field and returns a function that tears it down. */
export async function startApp(canvas: HTMLCanvasElement, stats: HTMLElement): Promise<() => void> {
    const engine = await createBabylonEngine(canvas);
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.06, 0.07, 0.09, 1);
    scene.skipPointerMovePicking = true; // nothing here reacts to hover

    const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 3.2, 210, Vector3.Zero(), scene);
    camera.attachControl(canvas, true);
    camera.maxZ = 1000;
    new HemisphericLight("light", new Vector3(0.3, 1, 0.2), scene);

    // One mesh and one material for every copy.
    const box = CreateBox("box", { size: 1 }, scene);
    const { matrices, colors } = buildInstanceData();
    box.thinInstanceSetBuffer("matrix", matrices, 16); // static buffer: the field never changes
    box.thinInstanceSetBuffer("color", colors, 4); // per-instance color, multiplied with the diffuse color
    box.isPickable = false;
    box.alwaysSelectAsActiveMesh = true; // always draw; snapshot rendering also needs this
    box.freezeWorldMatrix();

    const material = new StandardMaterial("boxMaterial", scene);
    material.diffuseColor = Color3.White();
    material.specularColor = Color3.Black();
    box.material = material;
    material.freeze(); // after the buffers exist, so the compiled shader includes instance colors

    // WebGPU only: record the frame once and replay it. Camera movement still works.
    const snapshot = engine.isWebGPU ? new SnapshotRenderingHelper(scene) : null;
    snapshot?.enableSnapshotRendering();

    scene.onBeforeRenderObservable.add(() => {
        camera.alpha += engine.getDeltaTime() * 0.00005;
    });
    engine.runRenderLoop(() => scene.render());

    const mode = engine.isWebGPU ? "WebGPU, fast snapshot rendering" : "WebGL2";
    const statsTimer = window.setInterval(() => {
        stats.textContent = `${engine.getFps().toFixed(0)} fps\n${(GRID * GRID).toLocaleString()} thin instances\n${mode}`;
    }, 250);

    const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);

    return () => {
        window.clearInterval(statsTimer);
        resizeObserver.disconnect();
        snapshot?.dispose();
        engine.dispose();
    };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const stats = document.getElementById("stats") as HTMLElement;
    await startApp(canvas, stats);
}

main().catch((error: unknown) => {
    console.error(error);
});
