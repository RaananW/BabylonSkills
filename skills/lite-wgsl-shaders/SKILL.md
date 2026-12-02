---
name: lite-wgsl-shaders
description: Author custom WGSL materials in Babylon Lite with createShaderMaterial, typed uniforms, textures, storage buffers, built-in material plugins, and Node Material snippet or JSON graphs. Use when writing a custom vertex/fragment shader, animating shader parameters, extending PBR or Standard shading without replacing it, or loading a Babylon Node Material in a WebGPU-only Lite scene.
license: Apache-2.0
metadata:
  engine: lite
  babylon-lite: ">=1.43.0 <1.44.0"
  last-verified: "2026-12-02"
---

# WGSL shaders in Babylon Lite

Use WGSL only. Import every API from `@babylonjs/lite`; do not deep-import shader helpers.

Choose the smallest extension point:

| Need | Use |
|---|---|
| Replace the complete surface shader | `createShaderMaterial` |
| Add a small effect to built-in PBR or Standard lighting | `MaterialPlugin` + `enableMaterialPlugins` |
| Load a graph exported by the Babylon Node Material Editor | `parseNodeMaterialFromSnippet` |
| Draw a fullscreen shader without scene geometry | `createEffectWrapper`; see `lite-postprocess` |
| Run compute work | `createComputeShader`; see `lite-compute` |

## Create a shader material

`createShaderMaterial` validates the declared attributes, uniforms, samplers, storage buffers, and
defines. It requires a `position` attribute. Babylon Lite prepends the declared interfaces to the
WGSL:

- `VertexInput` contains exactly the attributes listed in `attributes`.
- `shaderSystem` contains declared system uniforms such as `worldViewProjection`.
- `shaderUniforms` contains declared custom uniforms.
- A sampler named `albedo` becomes `albedo: texture_2d<f32>` and
  `albedoSampler: sampler`.

Vertex and fragment entry points are `mainVertex` and `mainFragment`.

```ts
import { createShaderMaterial, setShaderFloat, wgsl } from "@babylonjs/lite";

const material = createShaderMaterial({
    name: "pulse",
    vertexSource: wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
}
@vertex fn mainVertex(input: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.position = shaderSystem.worldViewProjection * vec4f(input.position, 1.0);
    out.normal = input.normal;
    return out;
}`,
    fragmentSource: wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
}
@fragment fn mainFragment(input: VertexOutput) -> @location(0) vec4f {
    let pulse = 0.5 + 0.5 * sin(shaderUniforms.time);
    let color = mix(vec3f(0.05, 0.2, 0.8), vec3f(1.0, 0.2, 0.05), pulse);
    return vec4f(color * (0.4 + 0.6 * abs(normalize(input.normal).y)), 1.0);
}`,
    attributes: ["position", "normal"],
    uniforms: ["worldViewProjection", { name: "time", type: "f32" }],
});

setShaderFloat(material, "time", 1.5);
```

Assign the material to a mesh, add the mesh before `registerScene`, and update animated values with
`setShaderUniform`, `setShaderFloat`, `setShaderVector3`, or `setShaderMatrix`. See the complete
procedural example in [assets/main.ts](assets/main.ts).

Supported custom uniform types are `f32`, `u32`, `i32`, `vec2<f32>`, `vec3<f32>`, `vec4<f32>`, and
`mat4x4<f32>`. The setter validates the element count. Do not mutate the `Float32Array` returned by
`getShaderUniform`; use a setter so the GPU upload is invalidated.

Declare textures in `samplers`, then bind them with `setShaderTexture`. Declare read-only storage
buffers in `storageBuffers`, then bind them with `setShaderStorageBuffer`. Use
`setShaderAttributeFormats` before scene registration when an attribute has a non-canonical GPU
format, such as a `float32x4` position whose `.w` carries extra data.

## Extend PBR or Standard materials

Use a material plugin when the built-in lighting model should remain intact. Attach the plugin,
enable the bridge on the scene, then register:

```ts
import {
    enableMaterialPlugins,
    type MaterialPlugin,
    type PbrMaterialProps,
    type SceneContext,
} from "@babylonjs/lite";

const coolTint: MaterialPlugin = {
    name: "cool-tint",
    getCustomCode(stage) {
        if (stage !== "fragment") return null;
        return {
            CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
color.r = color.r * 0.75;
color.g = color.g * 0.9;
color.b = min(color.b * 1.2, 1.0);`,
        };
    },
};

export function addCoolTint(scene: SceneContext, material: PbrMaterialProps): void {
    material.plugins = [coolTint];
    enableMaterialPlugins(scene);
}
```

Call `enableMaterialPlugins(scene)` after adding plugin materials and before `registerScene`.
Plugins may also declare UBO fields, varyings, and samplers through `getUniforms`, `getVaryings`,
and `getSamplers`. If shader-affecting plugin state changes after registration, call
`reconcileMaterialPlugins(scene, material)`.

## Load a Node Material graph

`parseNodeMaterialFromSnippet` accepts either a snippet-server ID or inline editor JSON. Supplying
`json` bypasses the network. Texture overrides are keyed by the graph's texture block name.

```ts
import {
    parseNodeMaterialFromSnippet,
    type EngineContext,
    type NodeMaterial,
} from "@babylonjs/lite";

export async function loadNodeGraph(engine: EngineContext, json: object): Promise<NodeMaterial> {
    return parseNodeMaterialFromSnippet(engine, "", { json });
}
```

Use `createNodeMaterialBlockLoader` when the graph's block set is known and bundle size matters.
Node Material parsing is asynchronous because block emitters and optional features may be loaded
lazily.

## Render state

Set render state in `createShaderMaterial`:

- `needAlphaBlending: true` enables blending and defaults `depthWrite` to `false`.
- `blendMode: "additive"` is suitable for light and glow effects.
- `backFaceCulling` defaults to `true`.
- `depthCompare` defaults to reverse-Z `"greater-equal"`.
- `topology` supports point, line, and triangle lists; strip topologies are rejected.

## Don't

- Don't write GLSL or use Babylon.js `ShaderMaterial`, `Effect.ShadersStore`, or the `BABYLON`
  global.
- Don't declare a WGSL binding yourself for a ShaderMaterial uniform or sampler; declare it in the
  options and use the injected `shaderSystem`, `shaderUniforms`, and sampler names.
- Don't omit `position` from `attributes`.
- Don't mutate a uniform's returned backing array directly.
- Don't attach plugins after registration without reconciling the material.
- Don't fetch Node Material JSON when it is already available locally; pass it through `json`.
