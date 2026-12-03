import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine } from "@babylonjs/core/Engines/engine";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { EquiRectangularCubeTexture } from "@babylonjs/core/Materials/Textures/equiRectangularCubeTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Scene } from "@babylonjs/core/scene";

/** WebGPU when the browser has an adapter, WebGL2 otherwise. */
async function createBabylonEngine(canvas: HTMLCanvasElement): Promise<AbstractEngine> {
    if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
        await engine.initAsync();
        return engine;
    }
    return new Engine(canvas, true, { adaptToDeviceRatio: true });
}

/**
 * Network-free environment: paint a sky gradient as an equirectangular image and let Babylon.js
 * convert it to a cube map. PBR materials read reflections from its mips and diffuse light from its
 * spherical harmonics. In production, load a prefiltered .env file instead.
 */
function createSkyEnvironment(scene: Scene): EquiRectangularCubeTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is unavailable");
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, "#2b5fa6"); // zenith
    gradient.addColorStop(0.48, "#d4e4f2"); // horizon haze
    gradient.addColorStop(0.52, "#8b8475"); // ground bounce
    gradient.addColorStop(1, "#3b362e"); // nadir
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const environment = new EquiRectangularCubeTexture(canvas.toDataURL("image/png"), scene, 128);
    environment.name = "sky";
    return environment;
}

/** The same cube map drawn behind everything, like scene.createDefaultSkybox(environment, true). */
function createSkybox(scene: Scene, environment: EquiRectangularCubeTexture): void {
    const skyTexture = environment.clone();
    skyTexture.coordinatesMode = Texture.SKYBOX_MODE;

    const material = new PBRMaterial("skybox", scene);
    material.reflectionTexture = skyTexture;
    material.microSurface = 1; // 1 - blur
    material.disableLighting = true;
    material.backFaceCulling = false;
    material.twoSidedLighting = true;

    const skybox = CreateBox("skybox", { size: 500 }, scene);
    skybox.material = material;
    skybox.infiniteDistance = true;
    skybox.ignoreCameraMaxZ = true;
    skybox.isPickable = false;
}

/** A checker albedo map generated on the CPU. Color maps stay in gamma (sRGB) space, the default. */
function createCheckerTexture(scene: Scene): RawTexture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const light = ((x >> 3) + (y >> 3)) % 2 === 0;
            const i = (y * size + x) * 4;
            data.set(light ? [200, 196, 188, 255] : [92, 90, 86, 255], i);
        }
    }
    const texture = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    texture.uScale = 6;
    texture.vScale = 6;
    texture.anisotropicFilteringLevel = 8; // sharper at grazing angles
    return texture;
}

/** Starts the scene and returns a function that tears it down. */
export async function startApp(canvas: HTMLCanvasElement): Promise<() => void> {
    const engine = await createBabylonEngine(canvas);
    const scene = new Scene(engine);

    const camera = new ArcRotateCamera("camera", -Math.PI / 2.4, Math.PI / 2.8, 11, new Vector3(0, 0.8, 0), scene);
    camera.attachControl(canvas, true);
    camera.lowerRadiusLimit = 4;
    camera.upperRadiusLimit = 30;
    camera.upperBetaLimit = Math.PI / 2.05; // stay above the ground

    // Image-based lighting and the visible sky.
    const environment = createSkyEnvironment(scene);
    scene.environmentTexture = environment;
    createSkybox(scene, environment);

    // Filmic tone mapping keeps bright highlights from clipping.
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.exposure = 1;

    // The sun. A directional light shoots its shadow map from `position`, so keep it outside the scene.
    const direction = new Vector3(-1, -2, -1).normalize();
    const sun = new DirectionalLight("sun", direction, scene);
    sun.position = direction.scale(-20);
    sun.intensity = 2.5;
    sun.autoCalcShadowZBounds = true; // fit near/far planes to the casters every frame

    const shadows = new ShadowGenerator(2048, sun);
    shadows.usePercentageCloserFiltering = true; // falls back to Poisson sampling without shadow samplers
    shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;

    const ground = CreateGround("ground", { width: 16, height: 16 }, scene);
    const groundMaterial = new PBRMaterial("groundMaterial", scene);
    groundMaterial.albedoTexture = createCheckerTexture(scene);
    groundMaterial.metallic = 0;
    groundMaterial.roughness = 0.9;
    ground.material = groundMaterial;
    ground.receiveShadows = true;

    const gold = new PBRMaterial("gold", scene);
    gold.albedoColor = new Color3(1.0, 0.766, 0.336); // linear base color
    gold.metallic = 1;
    gold.roughness = 0.25;

    const carPaint = new PBRMaterial("carPaint", scene);
    carPaint.albedoColor = new Color3(0.6, 0.02, 0.02);
    carPaint.metallic = 0;
    carPaint.roughness = 0.5;
    carPaint.clearCoat.isEnabled = true;
    carPaint.clearCoat.intensity = 1;
    carPaint.clearCoat.roughness = 0.05;

    const velvet = new PBRMaterial("velvet", scene);
    velvet.albedoColor = new Color3(0.08, 0.1, 0.35);
    velvet.metallic = 0;
    velvet.roughness = 0.8;
    velvet.sheen.isEnabled = true;
    velvet.sheen.color = new Color3(0.7, 0.75, 1);
    velvet.sheen.intensity = 1;

    const brushed = new PBRMaterial("brushedSteel", scene);
    brushed.albedoColor = new Color3(0.8, 0.8, 0.82);
    brushed.metallic = 1;
    brushed.roughness = 0.35;
    brushed.anisotropy.isEnabled = true;
    brushed.anisotropy.intensity = 0.8;
    brushed.anisotropy.direction = new Vector2(1, 0);

    const materials = [gold, carPaint, velvet];
    materials.forEach((material, i) => {
        const sphere = CreateSphere(`sphere${i}`, { diameter: 1.6, segments: 48 }, scene);
        sphere.position.set((i - 1) * 2.2, 0.8, 1);
        sphere.material = material;
        shadows.addShadowCaster(sphere);
    });

    const column = CreateCylinder("column", { height: 2.4, diameter: 1, tessellation: 64 }, scene);
    column.position.set(0, 1.2, -1.6);
    column.material = brushed;
    shadows.addShadowCaster(column);

    engine.runRenderLoop(() => scene.render());

    const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);

    return () => {
        resizeObserver.disconnect();
        engine.dispose(); // disposes the scene, its textures, materials and shadow maps
    };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    await startApp(canvas);
}

main().catch((error: unknown) => {
    console.error(error);
});
