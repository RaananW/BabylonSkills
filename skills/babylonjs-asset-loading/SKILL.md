---
name: babylonjs-asset-loading
description: Load, reuse and export assets in Babylon.js (@babylonjs/core, @babylonjs/loaders, @babylonjs/serializers) - choosing LoadAssetContainerAsync, AppendSceneAsync, ImportMeshAsync or LoadSceneAsync, asset containers and instantiating copies, dynamic versus static loader registration, glTF plugin options, progress, File/bytes/data URL sources, Draco, meshopt and KTX2 decoders and self-hosting them, glTF extensions, animation groups, material variants, .env and HDR environments, Gaussian splats, AssetsManager, and GLB/glTF/OBJ/STL export. Use when a Babylon.js app loads models or environments, spawns many copies of one model, must work without the Babylon CDN, loads user-dropped files, switches material variants, tracks loading progress or exports a scene to a file.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-03"
---

# Asset loading and export in Babylon.js

This skill is for projects that already use Babylon.js or need something Babylon Lite can't do.
Lite loads glTF/GLB, `.env`/HDR environments, USD and Gaussian splats and exports GLB too: for a Lite
project, use the `lite-asset-loading` skill instead. Engine setup and a first glTF load are in
`babylonjs-getting-started`; OBJ, STL and FBX specifics are in `babylonjs-features-not-in-lite`.

[assets/main.ts](assets/main.ts) builds a model procedurally, exports it to GLB bytes with
`GLTF2Export`, loads the bytes into an asset container and instantiates three animated copies. It
needs no network. Decoder file lists and per-format notes are in
[references/decoders-and-formats.md](references/decoders-and-formats.md).

```bash
npm install --save-exact @babylonjs/core @babylonjs/loaders
npm install --save-exact @babylonjs/serializers   # only for exporting
```

Keep every `@babylonjs/*` package on the same exact version.

## 1. Pick the load function

All of them come from `@babylonjs/core/Loading/sceneLoader` and take `(source, scene, options)`,
except `LoadSceneAsync`, which takes the engine.

| Function | What happens | Use it for |
|---|---|---|
| `LoadAssetContainerAsync` | Returns an `AssetContainer`; nothing is added to the scene | The default: add later, remove, instantiate copies, unload cleanly |
| `AppendSceneAsync` | Adds everything (meshes, lights, cameras, materials); returns nothing | Merging a whole file into the current scene |
| `ImportMeshAsync` | Adds and returns `{ meshes, animationGroups, skeletons, transformNodes, lights, ... }` | Using the new objects right away; `meshNames` filters what is imported |
| `LoadSceneAsync` | Creates and returns a new `Scene` (disposed again if loading fails) | A file that is the whole scene. Render it yourself, and add a camera if the file has none |
| `ImportAnimationsAsync` | Retargets the file's animations onto existing nodes by name | Animation-only files. `overwriteAnimations` defaults to `true`, which disposes the scene's existing animation groups |

The `SceneLoader` class and the camelCase aliases (`loadAssetContainerAsync` and so on) are
deprecated. Use the PascalCase module functions.

## 2. Register loaders: dynamic or static

No format loads until a loader is registered. Pick one style per app.

**Dynamic (recommended).** One call registers the glTF/GLB, OBJ, STL, FBX, BVH, splat
(`.splat`, `.ply`, `.spz`, `.sog`) and USD loaders, plus every built-in glTF extension. Each loader
and extension module is fetched with `import()` the first time a file needs it. The main bundle
stays small; the first load of a format costs one extra chunk request.

```ts
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";

registerBuiltInLoaders(); // once, at startup, before the first load
```

**Static.** Side-effect imports put the code in the main bundle, with no extra round trip, and you
choose exactly which glTF extensions exist:

```ts
import "@babylonjs/loaders/glTF/2.0/glTFLoader"; // glTF 2.0 loader with no extensions
import "@babylonjs/loaders/glTF/2.0/Extensions/KHR_draco_mesh_compression";
import "@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_transform";
import "@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_variants";
```

- `import "@babylonjs/loaders/glTF/2.0"` registers the loader plus every extension statically.
  Don't import the `@babylonjs/loaders` root; it pulls in every loader.
- With static imports, a missing extension is fatal only when the file lists it in
  `extensionsRequired` ("Required extension ... is not available"). If it's only in
  `extensionsUsed`, it is silently skipped and the model looks wrong (no texture transforms, no
  clearcoat). Use dynamic registration when you don't control the files.
- `@babylonjs/loaders/glTF/glTFFileLoader` on its own registers the `.glb`/`.gltf` plugin without the
  2.0 parser. Loads then fail with "Unsupported version: 2.0".

## 3. Sources: URL, File, bytes, data URL

```ts
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Scene } from "@babylonjs/core/scene";

/** A file from <input type="file"> or drag-and-drop. The extension comes from file.name. */
export async function loadDroppedFile(scene: Scene, file: File): Promise<AssetContainer> {
    return await LoadAssetContainerAsync(file, scene);
}

/** Bytes from fetch(), IndexedDB or a worker. The format can't be detected, so name it. */
export async function loadGlbBytes(scene: Scene, bytes: Uint8Array): Promise<AssetContainer> {
    return await LoadAssetContainerAsync(bytes, scene, { pluginExtension: ".glb" });
}

/** A blob: URL has no file extension either. */
export async function loadGlbBlob(scene: Scene, blob: Blob): Promise<AssetContainer> {
    const url = URL.createObjectURL(blob);
    try {
        return await LoadAssetContainerAsync(url, scene, { pluginExtension: ".glb" });
    } finally {
        URL.revokeObjectURL(url);
    }
}
```

- A URL also sets `rootUrl` to its folder, so a `.gltf` finds its `.bin` and textures beside it.
  For bytes or a `File`, external resources resolve against the `rootUrl` option (default `""`).
  Prefer self-contained `.glb` for uploads; a dropped `.gltf` can't see the other dropped files.
- Bytes (`ArrayBufferView`) without `pluginExtension` throw "When using ArrayBufferView to load data
  the file extension must be provided". Bytes work only for binary formats (`.glb`, splats, USD);
  `.gltf` JSON as bytes is rejected.
- `data:model/gltf-binary;base64,...` (or `application/octet-stream`) and a `data:` string holding
  glTF JSON are detected without `pluginExtension`.
- URLs on another origin need CORS headers.

## 4. Options, progress and cancellation

`pluginOptions` is keyed by loader name: `gltf`, `obj`, `splat`, `usd` and so on.

```ts
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Scene } from "@babylonjs/core/scene";
// Type-only: adds typing for pluginOptions.gltf without registering anything.
import type {} from "@babylonjs/loaders/glTF/glTFFileLoader";
// Side-effect-free module that exports the glTF loader enums.
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/glTFFileLoader.pure";

export async function loadCharacter(scene: Scene, url: string, onPercent: (percent: number) => void): Promise<AssetContainer> {
    return await LoadAssetContainerAsync(url, scene, {
        onProgress: (event) => {
            if (event.lengthComputable && event.total > 0) onPercent((event.loaded / event.total) * 100);
        },
        pluginOptions: {
            gltf: {
                animationStartMode: GLTFLoaderAnimationStartMode.NONE, // default FIRST loops the first clip
                compileMaterials: true, // compile shaders while loading, not on the first frame
                onMeshLoaded: (mesh) => {
                    mesh.receiveShadows = true;
                },
                extensionOptions: { MSFT_lod: { maxLODsToLoad: 1 } },
            },
        },
    });
}
```

- Without the type-only import, `pluginOptions.gltf` is an untyped record: typos compile and
  callback parameters are implicitly `any`. Each glTF extension module types its own
  `extensionOptions` entry the same way.
- Don't import the enum from `@babylonjs/loaders/glTF/glTFFileLoader` in a dynamic setup. That
  module registers a static plugin without the 2.0 parser; if it runs after
  `registerBuiltInLoaders()`, every glTF load fails.
- `onProgress` receives an `ISceneLoaderProgressEvent` (`lengthComputable`, `loaded`, `total`), not a
  DOM `ProgressEvent`. Let TypeScript infer it, or import the type from `Loading/sceneLoader`.
- The glTF loader sums progress over all of a file's requests, so `total` can grow as buffers and
  textures start. It is `0` when a server sends no length; show a spinner then.
- `LoadAssetContainerAsync` starts the first animation group too, unless you set `NONE`.
- There is no `AbortSignal` option. To abandon a load, let it settle and dispose the result.

## 5. Asset containers and copies

```ts
import type { AssetContainer, InstantiatedEntries } from "@babylonjs/core/assetContainer";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

export function spawnCopies(container: AssetContainer, count: number): InstantiatedEntries[] {
    const copies: InstantiatedEntries[] = [];
    for (let i = 0; i < count; i++) {
        const entries = container.instantiateModelsToScene((name) => `${name}_${i}`, false, { doNotInstantiate: true });
        (entries.rootNodes[0] as TransformNode).position.x = i * 2;
        entries.animationGroups[0]?.start(true);
        copies.push(entries);
    }
    return copies;
}

export function unload(container: AssetContainer, copies: InstantiatedEntries[]): void {
    for (const entries of copies) entries.dispose(); // copies first: they share geometry and materials
    container.dispose();
}
```

- `addAllToScene()` and `removeAllFromScene()` toggle the original objects without reloading them;
  `addToScene(predicate)` and `removeFromScene(predicate)` handle a subset.
- `instantiateModelsToScene(nameFunction, cloneMaterials, options)` clones nodes (sharing geometry),
  clones skeletons and animation groups, and returns `{ rootNodes, skeletons, animationGroups }`.
  `nameFunction` renames nodes and animation groups; `cloneMaterials: true` gives each copy its own
  materials. `doNotInstantiate: false` uses `InstancedMesh` for unskinned meshes; skinned meshes are
  always cloned. `rootNodes` is typed `Node[]`, so cast a root to `TransformNode` before moving it.
- `container.dispose()` disposes the shared geometries, materials and textures, which breaks live
  copies. Dispose the copies first. Disposing the scene disposes a container that was never added.
- The glTF loader adds a `__root__` node that converts glTF's right-handed data to the scene's
  left-handed system. Move, scale or parent that node; don't reset its rotation or scaling.

## 6. glTF extensions, animation groups and material variants

- Built-in extensions load automatically when the file uses them (dynamic registration) or when you
  imported their module (static registration). Turn one off with
  `extensionOptions: { KHR_materials_sheen: { enabled: false } }`.
- Clips arrive as `AnimationGroup`s on `container.animationGroups` or `result.animationGroups`.
  Stop the auto-started one, or set `animationStartMode`, before switching clips. Blend with
  `group.weight`; play a range with `start(loop, speedRatio, from, to)`.
- Material variants (`KHR_materials_variants`) switch without reloading:

```ts
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { Scene } from "@babylonjs/core/scene";
import type {} from "@babylonjs/loaders/glTF/glTFFileLoader";
import type {} from "@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_variants";

export async function loadShoe(scene: Scene, url: string): Promise<(variant: string) => void> {
    let choose: (variant: string) => void = () => {};
    const container = await LoadAssetContainerAsync(url, scene, {
        pluginOptions: {
            gltf: {
                extensionOptions: {
                    KHR_materials_variants: {
                        defaultVariant: "midnight",
                        onLoaded: (controller) => {
                            console.log("variants:", controller.variants);
                            choose = (variant) => {
                                controller.selectedVariant = variant;
                            };
                        },
                    },
                },
            },
        },
    });
    container.addAllToScene();
    return (variant) => choose(variant);
}
```

The static helpers `KHR_materials_variants.GetAvailableVariants(root)` and `SelectVariant(root, name)`
(from `@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_variants`) do the same on a loaded root
node, but importing that module registers the extension statically.

## 7. Decoders: Draco, meshopt, KTX2/Basis

Compressed glTF files need WebAssembly decoders. By default Babylon.js downloads them from
`https://cdn.babylonjs.com` (versioned to the engine, for example `/v9.38.0/`) when a file first
needs them. Draco and KTX2 decode in web workers.

To self-host every default-CDN decoder at once, copy the files listed in the reference into your
public folder, keeping the CDN's relative paths, and set the script base URL before the first load:

```ts
import { Tools } from "@babylonjs/core/Misc/tools";

Tools.ScriptBaseUrl = "/babylon"; // https://cdn.babylonjs.com/<file> becomes /babylon/<file>
```

To point one decoder somewhere specific instead:

```ts no-check
DracoDecoder.DefaultConfiguration = { wasmUrl, wasmBinaryUrl, fallbackUrl, numWorkers: 2 };
MeshoptCompression.Configuration = { decoder: { url: "/decoders/meshopt_decoder.js" } };
KhronosTextureContainer2.URLConfig.jsDecoderModule = "/decoders/babylon.ktx2Decoder.js";
```

These come from `@babylonjs/core/Meshes/Compression/dracoDecoder`,
`@babylonjs/core/Meshes/Compression/meshoptCompression` and
`@babylonjs/core/Misc/khronosTextureContainer2`. Set them before the first load; the decoders are
created lazily and reused. The glTF Draco extension stays disabled when
`DracoDecoder.DefaultAvailable` is false.

## 8. Environments

```ts
import { CubeTexture } from "@babylonjs/core/Materials/Textures/cubeTexture";
import { HDRCubeTexture } from "@babylonjs/core/Materials/Textures/hdrCubeTexture";
import type { Scene } from "@babylonjs/core/scene";

/** A prefiltered .env file: small and fast, the production choice for PBR reflections. */
export function useEnvFile(scene: Scene, url: string): CubeTexture {
    const environment = CubeTexture.CreateFromPrefilteredData(url, scene);
    scene.environmentTexture = environment;
    return environment;
}

/** An equirectangular .hdr, converted to a 256 px cube and prefiltered on the GPU at load. */
export function useHdrFile(scene: Scene, url: string): HDRCubeTexture {
    const environment = new HDRCubeTexture(url, scene, 256, false, true, false, true);
    scene.environmentTexture = environment;
    return environment;
}
```

- Import `CubeTexture` from `Materials/Textures/cubeTexture`, not `cubeTexture.pure`: the non-pure
  module attaches `CreateFromPrefilteredData`.
- Without `prefilterOnLoad` (the 7th argument), an HDR environment makes rough PBR surfaces look
  mirror-like. Prefiltering costs GPU time at load, so ship `.env` files when you can.
- `scene.createDefaultSkybox(environment, true, 1000, 0.3)` and `scene.createDefaultEnvironment(options)`
  need `import "@babylonjs/core/Helpers/sceneHelpers";`. Alternatively, construct the helper directly
  with `new EnvironmentHelper(options, scene)` from `@babylonjs/core/Helpers/environmentHelper`.
- The environment helper downloads an `.env`, a ground `.png` and a skybox `.dds` from
  `assets.babylonjs.com`. Avoid that by setting `scene.environmentTexture` first (it keeps an
  existing one), passing `createGround: false` / `createSkybox: false` or your own textures, or
  setting `Tools.AssetBaseUrl` to a self-hosted copy.

## 9. Gaussian splats, other formats and AssetsManager

- Splats (`.splat`, `.ply`, `.spz`, `.sog`, and glTF `KHR_gaussian_splatting`) load through the same
  functions and produce a `GaussianSplattingMesh`. Options go in `pluginOptions.splat`. By default
  `.spz` fetches a WebAssembly parser and zipped `.sog` fetches fflate, both from unpkg.com; the
  reference shows how to stay offline.
- `AssetsManager` (`@babylonjs/core/Misc/assetsManager`) is not deprecated, but its tasks wrap the
  deprecated callback loaders, and it shows the default loading screen unless
  `useDefaultLoadingScreen = false`. For new code, prefer `Promise.all` over the module functions;
  keep `AssetsManager` where it is already used or its task events are wanted.

## 10. Export

```ts
import type { Scene } from "@babylonjs/core/scene";
import { GLTF2Export } from "@babylonjs/serializers/glTF/2.0/glTFSerializer";

export async function exportGlb(scene: Scene): Promise<Blob> {
    const data = await GLTF2Export.GLBAsync(scene, "scene.glb", {
        shouldExportNode: (node) => node.metadata?.noExport !== true,
    });
    return data.files["scene.glb"] as Blob; // data.downloadFiles() saves it instead
}
```

- `GLBAsync` produces one `<name>.glb` `Blob`. `GLTFAsync` produces `<name>.gltf` (a JSON string),
  `<name>.bin` and texture files.
- Both wait for `scene.whenReadyAsync()` unless `exportWithoutWaitingForScene: true`. Coordinates are
  converted to glTF's right-handed system for you.
- Lights, texture transforms and material extensions are written only when their serializer
  extension is registered: import `@babylonjs/serializers/glTF/2.0` for all of them, or single
  modules such as `@babylonjs/serializers/glTF/2.0/Extensions/KHR_lights_punctual`.
- OBJ: `OBJExport.OBJ(meshes)` from `@babylonjs/serializers/OBJ/objSerializer` returns the text.
  STL: `STLExport.CreateSTL(meshes, false)` from `@babylonjs/serializers/stl/stlSerializer`. Pass
  `false` as the second argument; it defaults to `true`, which triggers a browser download. USDZ is
  in the reference.

## Don't

- Don't use Babylon Lite APIs (`loadGltf`, `addToScene`) here, or mix objects from the two engines.
- Don't use `SceneLoader.ImportMesh`, `SceneLoader.Append` or `SceneLoader.LoadAssetContainer` in
  new code.
- Don't load before registering loaders ("Unable to find a plugin to load .glb files").
- Don't import the `@babylonjs/loaders` root, or `@babylonjs/loaders/glTF/glTFFileLoader` alone.
- Don't load bytes or `blob:` URLs without `pluginExtension`.
- Don't dispose an asset container while its instantiated copies are still in the scene.
- Don't assume a container load is idle: the first animation group starts unless
  `animationStartMode` is `NONE`.
- Don't depend on cdn.babylonjs.com, unpkg.com or assets.babylonjs.com in an app that must work
  offline or under a strict CSP; self-host decoders and environment files.
- Don't use `HDRCubeTexture` without `prefilterOnLoad` as a PBR environment.
- Don't leave `STLExport.CreateSTL`'s `download` argument at its default when you want the data.
