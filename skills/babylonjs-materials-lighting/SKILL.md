---
name: babylonjs-materials-lighting
description: Materials, textures, lights, image-based lighting and shadows in Babylon.js (@babylonjs/core) with tree-shakable imports - PBRMaterial metallic-roughness with albedo, ORM, normal and emissive maps, clear coat, sheen, anisotropy and subsurface; StandardMaterial; texture color space, invertY and sampling; .env environments, skyboxes and createDefaultEnvironment; tone mapping and exposure; hemispheric, directional, point, spot and area lights; ShadowGenerator with PCF or contact-hardening shadows, cascaded shadow maps, bias; GridMaterial and other @babylonjs/materials. Use when a Babylon.js scene looks flat, too dark or washed out, PBR objects look black or mirror-like, textures look wrong, shadows are missing, clipped, blocky or acne-covered, or when lighting a Babylon.js product viewer, game or architectural scene.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-03"
---

# Materials, lighting and shadows in Babylon.js

This skill is for projects that already use Babylon.js or need something Babylon Lite can't do. For
a new WebGPU project, use Babylon Lite with the `lite-materials` and `lite-lights-shadows` skills
instead. Set up the engine and scene with `babylonjs-getting-started`; point-light (cube) shadows are
covered in `babylonjs-features-not-in-lite`.

[assets/main.ts](assets/main.ts) is a complete, network-free scene: PBR metal, clear-coat, sheen and
anisotropic objects, a procedural sky environment and skybox, tone mapping, and a sun with PCF
shadows.

## 1. Imports this skill needs

Import each class from its own module. These facts hold for 9.x deep imports:

| You use | Import | Notes |
|---|---|---|
| `PBRMaterial` | `@babylonjs/core/Materials/PBR/pbrMaterial` | Also registers the spherical harmonics that diffuse IBL needs |
| `StandardMaterial` | `@babylonjs/core/Materials/standardMaterial` | |
| `ShadowGenerator` | `@babylonjs/core/Lights/Shadows/shadowGenerator` | Registers its scene component itself; no extra import |
| `CascadedShadowGenerator` | `@babylonjs/core/Lights/Shadows/cascadedShadowGenerator` | |
| `.env`, `.dds`, `.ktx`/`.ktx2` cube files | none | `CubeTexture` loads the right loader on demand. `.hdr` needs `HDRCubeTexture` (section 4) |
| `scene.createDefaultSkybox`, `scene.createDefaultEnvironment` | `import "@babylonjs/core/Helpers/sceneHelpers";` | Also bundles the VR and XR helpers |
| `GridMaterial`, `SkyMaterial`, ... | `@babylonjs/materials/grid/gridMaterial` (one folder each) | Never the package root, which loads every material |

## 2. PBR or Standard material

Use `PBRMaterial` for anything that should look physically correct, matches glTF assets (the glTF
loader creates `PBRMaterial`), or uses an environment. Use `StandardMaterial` for simple Blinn-Phong
shading, unlit UI-like surfaces, or legacy scenes.

```ts
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";

export function createMaterials(scene: Scene): { metal: PBRMaterial; textured: PBRMaterial; plastic: StandardMaterial } {
    const metal = new PBRMaterial("metal", scene);
    metal.albedoColor = new Color3(0.95, 0.64, 0.54); // linear color
    metal.metallic = 1;
    metal.roughness = 0.3;

    const textured = new PBRMaterial("textured", scene);
    textured.albedoTexture = new Texture("/textures/crate_albedo.png", scene); // sRGB color map
    textured.metallicTexture = new Texture("/textures/crate_orm.png", scene); // glTF-style ORM
    textured.useAmbientOcclusionFromMetallicTextureRed = true;
    textured.useRoughnessFromMetallicTextureGreen = true;
    textured.useMetallnessFromMetallicTextureBlue = true;
    textured.metallic = 1; // multiplies the blue channel
    textured.roughness = 1; // multiplies the green channel
    textured.bumpTexture = new Texture("/textures/crate_normal.png", scene);
    textured.emissiveTexture = new Texture("/textures/crate_emissive.png", scene);
    textured.emissiveColor = Color3.White(); // the map is multiplied by this; default is black

    const plastic = new StandardMaterial("plastic", scene);
    plastic.diffuseColor = new Color3(0.1, 0.4, 0.9);
    plastic.specularColor = new Color3(0.2, 0.2, 0.2);
    plastic.specularPower = 32;
    return { metal, textured, plastic };
}
```

- Setting `metallic`, `roughness` or `metallicTexture` switches PBR to the metallic workflow, and the
  one you leave `null` counts as `1`. Set both: `roughness = 0.3` alone makes a fully metallic
  surface.
- A `PBRMaterial` with neither set uses the specular-glossiness workflow with white reflectivity and
  `microSurface` 0.9, so it looks like a polished mirror. Always set `metallic` and `roughness`.
- Without an environment texture, metals render nearly black because there's nothing to reflect. Add
  IBL (section 4).
- `directIntensity`, `environmentIntensity`, `emissiveIntensity` and `specularIntensity` scale the
  light sources per material.
- In WebGPU, `PBRMaterial` and `StandardMaterial` use their WGSL shaders; no shader conversion
  download happens.

Clear coat, sheen, anisotropy, iridescence and subsurface live in sub-objects on `PBRMaterial`. Turn
each on with `isEnabled` (subsurface uses `isTranslucencyEnabled` and `isRefractionEnabled`):

```ts no-check
carPaint.clearCoat.isEnabled = true;  carPaint.clearCoat.roughness = 0.05;
velvet.sheen.isEnabled = true;        velvet.sheen.color = new Color3(0.7, 0.75, 1);
brushed.anisotropy.isEnabled = true;  brushed.anisotropy.direction = new Vector2(1, 0);
```

All properties, glass and wax recipes are in
[references/pbr-extensions.md](references/pbr-extensions.md).

## 3. Textures: color space, orientation and sampling

```ts
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";

export function loadTileTextures(scene: Scene): { color: Texture; normal: Texture } {
    const color = new Texture("/textures/tiles_color.jpg", scene, {
        samplingMode: Texture.TRILINEAR_SAMPLINGMODE, // the default; NEAREST_SAMPLINGMODE for pixel art
    });
    color.uScale = 4; // repeat 4x; WRAP_ADDRESSMODE is the default
    color.vScale = 4;
    color.anisotropicFilteringLevel = 8; // sharper floors at grazing angles

    const normal = new Texture("/textures/tiles_normal.png", scene, { gammaSpace: false });
    normal.uScale = 4;
    normal.vScale = 4;
    return { color, normal };
}
```

- `gammaSpace` defaults to `true` (sRGB), which is right for color maps (albedo, diffuse, emissive).
  `PBRMaterial` reads `metallicTexture` and `bumpTexture` as linear data whatever the flag, but mark
  data maps `gammaSpace: false` anyway so other materials and tools treat them correctly.
- PBR colors set in code (`albedoColor`, `emissiveColor`) are linear. Convert an sRGB hex value
  with `Color3.FromHexString("#ff8800").toLinearSpace()`.
- `invertY` defaults to `true`, which matches Babylon.js mesh builders; keep it. The glTF loader
  creates its textures with `invertY: false` for glTF UVs, so pass `{ invertY: false }` when you
  replace a texture on a loaded glTF material.
- Sampling constants are static on `Texture`: `NEAREST_SAMPLINGMODE`, `BILINEAR_SAMPLINGMODE`,
  `TRILINEAR_SAMPLINGMODE`. Address modes: `wrapU`/`wrapV` with `Texture.CLAMP_ADDRESSMODE`,
  `WRAP_ADDRESSMODE` or `MIRROR_ADDRESSMODE`.
- Make textures from bytes with `RawTexture.CreateRGBATexture(data, width, height, scene, true)` or
  from a canvas with `DynamicTexture`.

## 4. Image-based lighting (environment)

An environment texture lights every PBR material: diffuse light from its spherical harmonics and
reflections from its mip levels. Use a prefiltered `.env` file in production, hosted with your app:

```ts
import { CubeTexture } from "@babylonjs/core/Materials/Textures/cubeTexture";
import type { Scene } from "@babylonjs/core/scene";

export function addEnvironment(scene: Scene, url = "/env/studio.env"): CubeTexture {
    const environment = CubeTexture.CreateFromPrefilteredData(url, scene);
    scene.environmentTexture = environment;
    scene.environmentIntensity = 1; // multiplies every PBR material's environmentIntensity
    environment.rotationY = Math.PI / 2; // turn the lighting around the scene
    return environment;
}
```

- An `.hdr` panorama works too: `new HDRCubeTexture(url, scene, 256, false, true, false, true)` from
  `Materials/Textures/hdrCubeTexture` (the last `true` prefilters it on the GPU after loading). To
  turn it into an `.env` file once, pass the loaded texture to `CreateEnvTextureAsync` from
  `Misc/environmentTextureTools`, which returns the file's bytes.
- With no file at all, paint a sky gradient into a canvas and pass `canvas.toDataURL()` to
  `new EquiRectangularCubeTexture(url, scene, 128)`. The example does this.
- Lower `material.environmentIntensity` on individual materials to dim reflections without dimming
  the skybox; `scene.environmentIntensity` dims both.

**Skybox.** Draw the environment behind the scene on a large box seen from the inside. This is what
`scene.createDefaultSkybox(environment, true)` builds; doing it by hand avoids the `sceneHelpers`
import:

```ts no-check
const skyTexture = environment.clone();
skyTexture.coordinatesMode = Texture.SKYBOX_MODE;
const skyMaterial = new PBRMaterial("skybox", scene);
skyMaterial.reflectionTexture = skyTexture;
skyMaterial.microSurface = 1; // lower values blur the sky
skyMaterial.disableLighting = true;
skyMaterial.backFaceCulling = false;
const skybox = CreateBox("skybox", { size: 500 }, scene);
skybox.material = skyMaterial;
skybox.infiniteDistance = true;
```

**`scene.createDefaultEnvironment()`** (needs `import "@babylonjs/core/Helpers/sceneHelpers";`)
creates a ground, a skybox, an environment and image-processing settings in one call. By default it
downloads three files from `assets.babylonjs.com`. Pass your own textures, or turn parts off, to
avoid the CDN:

```ts no-check
scene.environmentTexture = CubeTexture.CreateFromPrefilteredData("/env/studio.env", scene);
const helper = scene.createDefaultEnvironment({
    createGround: false, // or groundTexture: "/env/ground.png"
    createSkybox: false, // or skyboxTexture: yourCubeTexture
    // environmentTexture is only loaded when scene.environmentTexture is still empty
});
```

`Tools.AssetBaseUrl` (from `@babylonjs/core/Misc/tools`) redirects every `assets.babylonjs.com/core`
URL to your own server.

## 5. Image processing: tone mapping and exposure

```ts
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import type { Scene } from "@babylonjs/core/scene";

export function setupToneMapping(scene: Scene): void {
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true; // off by default
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES; // or TONEMAPPING_KHR_PBR_NEUTRAL for true product colors
    ip.exposure = 1.2;
    ip.contrast = 1.1;
}
```

Materials apply these settings in their own shader. When a post-process pipeline
(`DefaultRenderingPipeline`) handles image processing, set the values on the pipeline's
`imageProcessing` instead.

## 6. Lights

| Light | Constructor | Shadows |
|---|---|---|
| Hemispheric (sky/ground ambient) | `new HemisphericLight(name, up, scene)`; `groundColor` | No |
| Directional (sun) | `new DirectionalLight(name, direction, scene)` | `ShadowGenerator`, `CascadedShadowGenerator` |
| Point | `new PointLight(name, position, scene)` | Cube map (see `babylonjs-features-not-in-lite`) |
| Spot | `new SpotLight(name, position, direction, angle, exponent, scene)` | `ShadowGenerator` |
| Rectangular area | `new RectAreaLight(name, position, width, height, scene)` | No |

- Every light has `intensity` (default 1), `diffuse`, `specular`, `setEnabled()`, and
  `includedOnlyMeshes` / `excludedMeshes` arrays. Pushing into them updates the affected materials.
- Each material shades with at most `maxSimultaneousLights` lights (default 4); extra lights are
  silently ignored. Raise it on the materials that need more, or limit lights per mesh with
  `includedOnlyMeshes`.
- Falloff depends on the material. `PBRMaterial` uses inverse-square falloff for point and spot
  lights and ignores `range`, so a lamp 4 m away needs about 16 times the intensity of one 1 m away.
  `StandardMaterial` fades linearly to zero at `light.range` (unlimited by default). Set
  `pbr.usePhysicalLightFalloff = false` or `light.falloffType` to change it.
- `intensityMode` defaults to candela for point and spot lights and lux for directional lights.
- `RectAreaLight` (`@babylonjs/core/Lights/rectAreaLight`) downloads its lookup table from
  `assets.babylonjs.com` on first use (redirect with `Tools.AssetBaseUrl`) and casts no shadows.
- A hemispheric light is ambient fill. With an environment texture you usually don't need one, and it
  fills in shadows.

## 7. Shadows

```ts
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export function addSun(scene: Scene, casters: AbstractMesh[], receivers: AbstractMesh[]): ShadowGenerator {
    const direction = new Vector3(-1, -2, -1).normalize();
    const sun = new DirectionalLight("sun", direction, scene);
    sun.position = direction.scale(-30); // the shadow map is rendered from here
    sun.intensity = 2;
    sun.autoCalcShadowZBounds = true; // fit the depth range to the casters

    const shadows = new ShadowGenerator(2048, sun);
    shadows.usePercentageCloserFiltering = true; // soft edges (PCF)
    shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    shadows.bias = 0.0005; // raise if surfaces show stripes (acne)
    shadows.normalBias = 0.01; // raise for acne on curved or sloped surfaces

    for (const mesh of casters) shadows.addShadowCaster(mesh); // includes child meshes
    for (const mesh of receivers) mesh.receiveShadows = true;
    return shadows;
}
```

- Shadows are opt-in on both sides: `addShadowCaster` for casters and `receiveShadows = true` on
  every receiving mesh. `receiveShadows` doesn't propagate to children, so set it on each loaded mesh.
- A directional light's default `position` is just `-direction`, next to the origin. Casters
  behind that point are clipped from the shadow map. Move the light outside the scene or enable
  `autoCalcShadowZBounds`.
- `autoUpdateExtends` (default `true`) refits the shadow frustum to the casters each frame. One huge
  caster such as the ground makes the map blurry; don't add the ground as a caster.
- Shadows only remove direct light. Strong IBL or a hemispheric light makes them faint; lower
  `environmentIntensity` or raise the light's `intensity`. `shadows.darkness` (0 to 1) lightens
  them.
- `useContactHardeningShadow = true` gives PCSS shadows that sharpen near the contact point; tune
  `contactHardeningLightSizeUVRatio` (default 0.1).
- PCF and PCSS need comparison samplers (WebGL2, WebGPU). Elsewhere the generator falls back to
  Poisson sampling.
- Alpha-blended meshes don't cast by default. Set `shadows.transparencyShadow = true`, or use alpha
  testing for cutouts.

**Large outdoor scenes** need cascaded shadow maps (directional lights only, WebGL2 or WebGPU):

```ts
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";

export function addCascadedShadows(sun: DirectionalLight, camera: Camera, casters: AbstractMesh[]): CascadedShadowGenerator {
    const csm = new CascadedShadowGenerator(2048, sun, undefined, camera); // PCF on WebGL2 and WebGPU
    csm.numCascades = 4;
    csm.shadowMaxZ = 150; // shadows end here; much less than camera.maxZ keeps them sharp
    csm.lambda = 0.8; // 0 = even splits, 1 = logarithmic
    csm.stabilizeCascades = true; // stop shimmering while the camera moves
    csm.cascadeBlendPercentage = 0.1;
    for (const mesh of casters) csm.addShadowCaster(mesh);
    return csm;
}
```

- Construct it after the camera exists. Its `shadowMaxZ` defaults to the camera's `maxZ`, which
  wastes resolution in big scenes; values outside the camera's `minZ`..`maxZ` are ignored.
- Its filter can only be none, PCF or PCSS (`useContactHardeningShadow`).
- `autoCalcDepthBounds = true` fits the cascades to visible depth with an extra depth pass.
- Receivers still need `receiveShadows = true`.

To diagnose missing shadows, check in order: the light is a directional, spot or point light; the
caster is in `getShadowMap().renderList`; the receiver has `receiveShadows`; the receiver's material
has fewer than `maxSimultaneousLights` lights ahead of this one; the caster isn't behind the light's
`position`; and `light.shadowEnabled` is `true`.

## 8. Extra materials from @babylonjs/materials

Install `@babylonjs/materials` at the same exact version as `@babylonjs/core`. Each material imports
from its own folder and ships WGSL shaders (except `custom` and `legacy`).

```ts
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { Scene } from "@babylonjs/core/scene";
import { GridMaterial } from "@babylonjs/materials/grid/gridMaterial";

export function addEditorGrid(scene: Scene): void {
    const grid = new GridMaterial("grid", scene);
    grid.mainColor = new Color3(0.12, 0.13, 0.15);
    grid.lineColor = new Color3(0.45, 0.48, 0.52);
    grid.gridRatio = 1; // one cell per world unit
    grid.majorUnitFrequency = 10;
    grid.opacity = 0.98; // below 1 makes the gaps transparent
    CreateGround("grid", { width: 100, height: 100 }, scene).material = grid;
}
```

- Useful ones: `GridMaterial` (editor floors), `SkyMaterial` (procedural daylight sky for a skybox),
  `ShadowOnlyMaterial` (invisible shadow catcher for AR; it uses one light, so set `activeLight`
  when there are several), `TriPlanarMaterial` and `TerrainMaterial`.
- `GridMaterial` and `SkyMaterial` ignore lights and shadows. For a shadow catcher without the extra
  package, core's `BackgroundMaterial` has `shadowOnly`.

## Don't

- Don't leave `metallic` or `roughness` unset on a `PBRMaterial`; one unset value means `1`, and
  both unset means a mirror.
- Don't expect PBR metals to look right without `scene.environmentTexture`.
- Don't load an `.hdr` file with `CubeTexture`; it throws ".hdr not supported in Cube". Use
  `HDRCubeTexture` or convert it to `.env`.
- Don't call `createDefaultEnvironment()` with defaults in an offline or CSP-restricted app; it fetches
  from `assets.babylonjs.com`.
- Don't import from `@babylonjs/materials` or `@babylonjs/core` roots; use deep paths.
- Don't add a `HemisphericLight` to a `ShadowGenerator`; it can't cast shadows.
- Don't add more than `maxSimultaneousLights` lights to a material and expect them all to shade it.
- Don't put the ground in the shadow caster list of a directional light.
- Don't use Lite material helpers (`createPbrMaterial`, `setPbrEmissive`) here; they're for Babylon
  Lite scenes only.
