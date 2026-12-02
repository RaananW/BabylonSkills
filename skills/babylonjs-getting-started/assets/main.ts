import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine } from "@babylonjs/core/Engines/engine";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Scene } from "@babylonjs/core/scene";

/** WebGPU when the browser has an adapter, WebGL2 otherwise, from one code base. */
export async function createBabylonEngine(canvas: HTMLCanvasElement): Promise<AbstractEngine> {
    if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
        await engine.initAsync();
        return engine;
    }
    return new Engine(canvas, true, { adaptToDeviceRatio: true });
}

/** Starts a minimal Babylon.js scene and returns a function that tears it down. */
export async function startApp(canvas: HTMLCanvasElement): Promise<() => void> {
    const engine = await createBabylonEngine(canvas);
    const scene = new Scene(engine);

    const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 3, 6, new Vector3(0, 0.5, 0), scene);
    camera.attachControl(canvas, true);
    camera.lowerRadiusLimit = 2;

    const light = new HemisphericLight("light", new Vector3(0, 1, 0), scene);
    light.intensity = 1.2;

    const sphere = CreateSphere("sphere", { diameter: 1.5, segments: 32 }, scene);
    sphere.position.y = 1;
    const paint = new PBRMaterial("paint", scene);
    paint.albedoColor = new Color3(0.9, 0.1, 0.1);
    paint.metallic = 0.1;
    paint.roughness = 0.4;
    sphere.material = paint;

    const ground = CreateGround("ground", { width: 6, height: 6 }, scene);
    const groundMaterial = new StandardMaterial("groundMaterial", scene);
    groundMaterial.diffuseColor = new Color3(0.3, 0.32, 0.36);
    ground.material = groundMaterial;

    scene.onBeforeRenderObservable.add(() => {
        sphere.rotation.y += engine.getDeltaTime() * 0.001;
    });

    engine.runRenderLoop(() => scene.render());

    // Babylon.js does not track the canvas size by itself.
    const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);

    return () => {
        resizeObserver.disconnect();
        // Stops the render loop and disposes every scene, then releases the GPU context.
        engine.dispose();
    };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    await startApp(canvas);
}

main().catch((error: unknown) => {
    console.error(error);
});
