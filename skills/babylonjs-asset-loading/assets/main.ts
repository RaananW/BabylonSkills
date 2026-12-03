import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { InstantiatedEntries } from "@babylonjs/core/assetContainer";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
// This file is known to use no glTF extensions, so register only the glTF 2.0 loader, statically.
// When you don't control the files, call registerBuiltInLoaders() from "@babylonjs/loaders/dynamic" instead.
import "@babylonjs/loaders/glTF/2.0/glTFLoader";
import type {} from "@babylonjs/loaders/glTF/glTFFileLoader"; // typing for pluginOptions.gltf
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/glTFFileLoader.pure";
import { GLTF2Export } from "@babylonjs/serializers/glTF/2.0/glTFSerializer";

/** Builds a small robot in a throwaway scene and returns it as GLB bytes, standing in for a downloaded file. */
async function createRobotGlbAsync(engine: AbstractEngine): Promise<Uint8Array> {
    const source = new Scene(engine);

    const paint = new PBRMaterial("paint", source);
    paint.albedoColor = new Color3(0.95, 0.45, 0.1);
    paint.metallic = 0.1;
    paint.roughness = 0.5;
    const visor = new PBRMaterial("visor", source);
    visor.albedoColor = new Color3(0.05, 0.05, 0.08);
    visor.emissiveColor = new Color3(0.1, 0.8, 1);
    visor.metallic = 0;
    visor.roughness = 0.2;

    const body = CreateBox("body", { width: 0.9, height: 1, depth: 0.6 }, source);
    body.position.y = 0.5;
    body.material = paint;
    const head = CreateSphere("head", { diameter: 0.7, segments: 24 }, source);
    head.position.y = 1.35;
    head.material = paint;
    const eyes = CreateBox("eyes", { width: 0.45, height: 0.12, depth: 0.1 }, source);
    eyes.parent = head;
    eyes.position.set(0, 0.05, -0.32);
    eyes.material = visor;

    const lookAround = new Animation("lookAround", "rotation.y", 30, Animation.ANIMATIONTYPE_FLOAT, Animation.ANIMATIONLOOPMODE_CYCLE);
    lookAround.setKeys([
        { frame: 0, value: -0.7 },
        { frame: 30, value: 0.7 },
        { frame: 60, value: -0.7 },
    ]);
    const idle = new AnimationGroup("idle", source);
    idle.addTargetedAnimation(lookAround, head);

    const data = await GLTF2Export.GLBAsync(source, "robot.glb");
    source.dispose();
    const glb = data.files["robot.glb"] as Blob;
    return new Uint8Array(await glb.arrayBuffer());
}

/** Loads the GLB once into an asset container and places three animated copies. Returns the teardown. */
async function addRobotsAsync(scene: Scene, glb: Uint8Array): Promise<() => void> {
    const container = await LoadAssetContainerAsync(glb, scene, {
        pluginExtension: ".glb", // bytes carry no file name, so name the format
        pluginOptions: {
            gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE },
        },
    });

    const copies: InstantiatedEntries[] = [];
    for (let i = 0; i < 3; i++) {
        const entries = container.instantiateModelsToScene((name) => `${name}_${i}`);
        // rootNodes[0] is the loader's __root__ node: move it, but keep its handedness rotation and scaling.
        (entries.rootNodes[0] as TransformNode).position.x = (i - 1) * 1.6;
        entries.animationGroups[0]?.start(true, 0.8 + i * 0.3);
        copies.push(entries);
    }

    return () => {
        for (const entries of copies) entries.dispose(); // copies share the container's geometry and materials
        container.dispose();
    };
}

function main(): void {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = new Engine(canvas, true, { adaptToDeviceRatio: true });
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.12, 0.14, 0.18, 1);

    const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 2.6, 6, new Vector3(0, 0.8, 0), scene);
    camera.attachControl(canvas, true);
    new HemisphericLight("sky", new Vector3(0, 1, 0), scene).intensity = 0.7;
    new DirectionalLight("sun", new Vector3(-0.5, -1, 0.8), scene).intensity = 1.5;

    const ground = CreateGround("ground", { width: 8, height: 8 }, scene);
    const groundMaterial = new StandardMaterial("groundMaterial", scene);
    groundMaterial.diffuseColor = new Color3(0.3, 0.34, 0.4);
    ground.material = groundMaterial;

    engine.runRenderLoop(() => scene.render());
    const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);

    let unloadRobots: (() => void) | undefined;
    createRobotGlbAsync(engine)
        .then(async (glb) => {
            unloadRobots = await addRobotsAsync(scene, glb);
        })
        .catch((error: unknown) => console.error("Loading the robot failed:", error));

    window.addEventListener("pagehide", () => {
        unloadRobots?.();
        resizeObserver.disconnect();
        engine.dispose();
    });
}

main();
