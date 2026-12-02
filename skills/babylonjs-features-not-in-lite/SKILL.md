---
name: babylonjs-features-not-in-lite
description: How to build the features Babylon Lite has no API for, in Babylon.js (@babylonjs/core) with exact tree-shakable imports - WebGL fallback, OBJ/STL/FBX loading, point-light shadows, video textures, GUI, decals, follow and universal (FPS) cameras, and scene serialization to JSON. Use when a project needs one of these features, when the Lite feature table says "No Lite API found", or when a Babylon.js version of one of them renders nothing, can't find a loader, or reloads an empty scene.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-02"
---

# Babylon.js features that Babylon Lite doesn't have

This skill is for cases Lite can't handle. Before using it:

1. **Re-check Lite.** Look the feature up in the `choose-babylon-engine` skill's feature table, which
   is generated from the installed `@babylonjs/lite`, and search the `lite-api-reference` skill for
   related names. Lite adds features quickly, and its names differ from Babylon.js names.
2. **Consider keeping Lite.** Each section below says how to stay on Lite when that's reasonable.
3. **Otherwise move the whole scene to Babylon.js.** The engines can't share a scene. Set it up with
   the `babylonjs-getting-started` skill; its side-effect import table applies to everything here.

## WebGL fallback (no WebGPU)

Lite is WebGPU-only by design. Create a `WebGPUEngine` when `await WebGPUEngine.IsSupportedAsync` is
true and an `Engine` (WebGL2) otherwise; the full function is in `babylonjs-getting-started`. Stay on
Lite if an "unsupported browser" message is acceptable.

## OBJ, STL and FBX models

Stay on Lite by converting the files to glTF/GLB ahead of time when the models are known in advance.
For user-supplied files, register the loaders and use the scene loader functions:

```ts
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Scene } from "@babylonjs/core/scene";
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";

registerBuiltInLoaders(); // .obj, .stl, .fbx, .gltf/.glb, ...; each loader downloads on first use

/** Loads a model the user picked with <input type="file"> or dropped on the page. */
export async function addUserModel(scene: Scene, file: File): Promise<void> {
    const container = await LoadAssetContainerAsync(file, scene);
    const fallback = new StandardMaterial("modelMaterial", scene);
    for (const mesh of container.meshes) {
        mesh.material ??= fallback; // STL has no materials
    }
    container.addAllToScene();
}
```

- From a URL: `LoadAssetContainerAsync("/models/part.stl", scene)`. A `File` or URL tells the loader
  the format by its extension; otherwise pass `{ pluginExtension: ".obj" }`.
- The OBJ and STL loaders don't accept raw byte arrays (`Uint8Array`); pass a URL or a `File`.
- To bundle only some loaders, import them for their side effects instead of
  `registerBuiltInLoaders`: `import "@babylonjs/loaders/OBJ/objFileLoader";`,
  `"@babylonjs/loaders/STL/stlFileLoader"`, `"@babylonjs/loaders/FBX/fbxFileLoader"`.
- An OBJ file loads its `.mtl` file and textures by path relative to the OBJ's URL, so serve them
  next to it.

## Point-light shadows

Lite shadows directional and spot lights only. If one spot light can cover the area, stay on Lite.

```ts
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export function addLantern(scene: Scene, casters: AbstractMesh[], receivers: AbstractMesh[]): ShadowGenerator {
    const lantern = new PointLight("lantern", new Vector3(0, 2.5, 0), scene);
    lantern.intensity = 2;
    lantern.shadowMinZ = 0.1;
    lantern.shadowMaxZ = 20; // a tight range keeps depth precision

    const shadows = new ShadowGenerator(1024, lantern);
    shadows.usePoissonSampling = true;
    for (const mesh of casters) shadows.addShadowCaster(mesh);
    for (const mesh of receivers) mesh.receiveShadows = true;
    return shadows;
}
```

- A point light renders a cube shadow map (six passes per frame). Keep the map size and caster
  count small, and prefer one shadowed point light.
- Cube maps can't use every filter. PCF and PCSS fall back to Poisson sampling, and blurred
  exponential maps fall back to unblurred `useExponentialShadowMap`.
- Giving the point light a `direction` turns its shadow into a single spot-like map.
- `receiveShadows` is set on each receiving mesh; casting is opt-in through `addShadowCaster`.

## Video textures

```ts
import "@babylonjs/core/Engines/Extensions/engine.dynamicTexture";
import "@babylonjs/core/Engines/Extensions/engine.videoTexture";
import "@babylonjs/core/Engines/WebGPU/Extensions/engine.videoTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { VideoTexture } from "@babylonjs/core/Materials/Textures/videoTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export function playOnScreen(scene: Scene, screen: AbstractMesh, url: string): VideoTexture {
    const video = new VideoTexture("tv", url, scene, false, false, VideoTexture.TRILINEAR_SAMPLINGMODE, {
        autoPlay: true,
        muted: true, // browsers only autoplay muted video
        loop: true,
    });
    const material = new StandardMaterial("tvMaterial", scene);
    material.diffuseColor = Color3.Black();
    material.emissiveTexture = video; // shows the video unlit
    material.disableLighting = true;
    screen.material = material;
    return video;
}
```

- The three engine-extension imports are required with deep imports: neither engine module
  registers video upload. Without them rendering fails with "createDynamicTexture is not a
  function" (WebGL) or "updateVideoTexture is not a function" (WebGPU).
- To play sound, start playback from a user gesture: `video.video.muted = false; await video.video.play();`.
- `VideoTexture.CreateFromWebCamAsync(scene, constraints)` uses a camera stream instead of a URL.
- The video must be same-origin or served with CORS headers. Call `video.dispose()` to stop it.

## GUI

Use HTML/CSS over the canvas when it's enough; that keeps Lite. For in-world or WebXR UI, use
`@babylonjs/gui` as described in the `babylonjs-gui` skill.

## Decals

```ts
import "@babylonjs/core/Culling/ray"; // required for scene.pick
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateDecal } from "@babylonjs/core/Meshes/Builders/decalBuilder";
import type { Scene } from "@babylonjs/core/scene";

export function enableStickers(scene: Scene): void {
    const sticker = new DynamicTexture("sticker", 128, scene, false);
    const ctx = sticker.getContext();
    ctx.fillStyle = "#e53935";
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.fill();
    sticker.hasAlpha = true;
    sticker.update();

    const material = new StandardMaterial("stickerMaterial", scene);
    material.diffuseTexture = sticker;
    material.zOffset = -2; // draw on top of the surface without z-fighting

    scene.onPointerDown = () => {
        const hit = scene.pick(scene.pointerX, scene.pointerY);
        if (!hit.hit || !hit.pickedMesh || !hit.pickedPoint) return;
        const decal = CreateDecal("decal", hit.pickedMesh, {
            position: hit.pickedPoint,
            normal: hit.getNormal(true) ?? Vector3.Up(),
            size: new Vector3(0.3, 0.3, 0.3),
            localMode: true, // parent to the mesh so the decal moves with it
        });
        decal.material = material;
    };
}
```

- Each decal is a new mesh cut from the target's triangles, so it costs a draw call. For many marks
  on one mesh, Babylon.js can paint into a texture instead (`MeshUVSpaceRenderer`, `mesh.decalMap`).
- Picking needs a material on the target mesh; without one only its bounding box is hit and
  `pickedPoint` is `null`.

## Follow and first-person cameras

Lite has free and arc-rotate cameras. A chase camera can stay on Lite: move a free camera toward a
point behind the target each frame in `onBeforeRender`.

```ts
import "@babylonjs/core/Collisions/collisionCoordinator"; // required for checkCollisions
import { FollowCamera } from "@babylonjs/core/Cameras/followCamera";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export function addChaseCamera(scene: Scene, car: AbstractMesh): FollowCamera {
    const camera = new FollowCamera("chase", new Vector3(0, 5, -10), scene, car);
    camera.radius = 8; // distance from the target
    camera.heightOffset = 3; // height above the target
    camera.rotationOffset = 180; // degrees around the target; 180 is behind a target facing +Z
    camera.cameraAcceleration = 0.05;
    camera.maxCameraSpeed = 10;
    scene.activeCamera = camera;
    return camera;
}

export function addWalkCamera(scene: Scene, canvas: HTMLCanvasElement, walls: AbstractMesh[]): UniversalCamera {
    const camera = new UniversalCamera("player", new Vector3(0, 1.8, -5), scene);
    camera.setTarget(new Vector3(0, 1.8, 0));
    camera.attachControl(canvas, true);
    camera.keysUp = [87]; // W (keyCode values)
    camera.keysDown = [83]; // S
    camera.keysLeft = [65]; // A
    camera.keysRight = [68]; // D
    camera.speed = 0.3;

    scene.gravity = new Vector3(0, -0.15, 0);
    scene.collisionsEnabled = true;
    camera.applyGravity = true;
    camera.checkCollisions = true;
    camera.ellipsoid = new Vector3(0.4, 0.9, 0.4); // body half-size
    for (const wall of walls) wall.checkCollisions = true;
    scene.activeCamera = camera;
    return camera;
}
```

- `UniversalCamera` is a free camera with keyboard, mouse, touch and gamepad input.
- Without the `collisionCoordinator` import, the first collision check throws.
- Key lists hold `KeyboardEvent.keyCode` numbers, not `key` strings.

## Scene serialization

Lite has no scene serializer. To stay on Lite, save your own app state (object ids, transforms,
colors) as JSON and rebuild the scene from it.

```ts
import "@babylonjs/core/Loading/Plugins/babylonFileLoader"; // .babylon loader
import "@babylonjs/core/Materials/imageProcessingConfiguration"; // needed to parse any material
import "@babylonjs/core/Meshes/groundMesh"; // needed to parse CreateGround meshes
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { LoadSceneAsync } from "@babylonjs/core/Loading/sceneLoader";
import { SceneSerializer } from "@babylonjs/core/Misc/sceneSerializer";
import type { Scene } from "@babylonjs/core/scene";

export function saveScene(scene: Scene): string {
    return JSON.stringify(SceneSerializer.Serialize(scene));
}

export async function loadScene(engine: AbstractEngine, json: string): Promise<Scene> {
    return LoadSceneAsync("data:" + json, engine, { pluginExtension: ".babylon" });
}
```

- `SceneSerializer.SerializeMesh(mesh)` saves one mesh (and its material). Load it into an existing
  scene with `AppendSceneAsync("data:" + json, scene, { pluginExtension: ".babylon" })`.
- Every class in the file must be registered before loading. Loading stops at the first class that
  isn't, yet the promise still resolves, so you get a partial scene (often no meshes or cameras) and
  no error. The `.babylon` loader registers the common cameras, lights and materials; a deep import
  registers the class it imports. Parsing any material also needs `imageProcessingConfiguration`,
  ground meshes need `Meshes/groundMesh`, and instances need `Meshes/instancedMesh`.
- During development, `CheckMissingImports()` from `@babylonjs/core/Misc/checkMissingImports` lists
  the known side-effect modules that aren't registered yet (such as `ColorCurves` and `GroundMesh`).
  It doesn't read your file, so also import the module of every class you save, and check the
  reloaded scene's content in tests.
- Textures loaded from ordinary URLs are saved as those URLs, so keep the files reachable. Textures
  from `data:` and `blob:` URLs are embedded as base64.

## Don't

- Don't use these Babylon.js APIs in a Lite scene, or mix objects from the two engines.
- Don't skip the side-effect imports shown in each example; most failures are silent.
- Don't add Babylon.js for a feature before re-checking the Lite feature table.
