# ShaderMaterial reference (Babylon.js 9.38)

Verified against `@babylonjs/core` 9.38: `Materials/shaderMaterial.pure.js`,
`Engines/WebGPU/webgpuShaderProcessorsWGSL.pure.js` and `Materials/effect.functions.js`.

## Where the code comes from

The third constructor argument (`shaderPath`) can be:

| Value | Lookup |
|---|---|
| `"name"` | `<name>VertexShader` and `<name>FragmentShader` (or `<name>PixelShader`) in `ShaderStore.ShadersStoreWGSL` for WGSL, `ShaderStore.ShadersStore` for GLSL |
| `{ vertex: "a", fragment: "b" }` | `aVertexShader` and `bFragmentShader` in the same stores |
| `{ vertexSource, fragmentSource }` | the strings themselves |
| `{ vertexElement, fragmentElement }` | the text of DOM elements with those ids |

A name that isn't in the store is fetched as a file (`<name>.vertex.fx`, `<name>.fragment.fx`)
relative to `ShaderStore.ShadersRepository` (GLSL) or `ShadersRepositoryWGSL`. Register code in the
store, or pass sources, to avoid that request.

`ShaderStore` lives in `@babylonjs/core/Engines/shaderStore`.

## Babylon WGSL dialect cheat sheet

| Purpose | WGSL in a ShaderMaterial | GLSL equivalent |
|---|---|---|
| Vertex attribute | `attribute uv : vec2<f32>;` then `vertexInputs.uv` | `attribute vec2 uv;` then `uv` |
| Varying (vertex side) | `varying vUV : vec2<f32>;` then `vertexOutputs.vUV = ...;` | `varying vec2 vUV;` then `vUV = ...;` |
| Varying (fragment side) | same declaration, read `fragmentInputs.vUV` | `varying vec2 vUV;` |
| Clip-space position | `vertexOutputs.position = ...;` | `gl_Position = ...;` |
| Uniform | `uniform tint : vec3<f32>;` then `uniforms.tint` | `uniform vec3 tint;` then `tint` |
| Texture | `var albedo : texture_2d<f32>;` and `var albedoSampler : sampler;` | `uniform sampler2D albedo;` |
| Sample | `textureSample(albedo, albedoSampler, uv)` | `texture2D(albedo, uv)` |
| Output color | `fragmentOutputs.color = ...;` | `gl_FragColor = ...;` |
| Fragment coordinate | `fragmentInputs.position` | `gl_FragCoord` |
| Front facing | `fragmentInputs.frontFacing` | `gl_FrontFacing` |
| Vertex / instance index | `vertexInputs.vertexIndex`, `vertexInputs.instanceIndex` | `gl_VertexID`, `gl_InstanceID` |
| Entry point | `@vertex fn main(input : VertexInputs) -> FragmentInputs { ... }` | `void main(void) { ... }` |

- The WGSL in a ShaderMaterial is preprocessed. Babylon removes `attribute`, `varying` and
  `uniform` lines and generates `VertexInputs`, `FragmentInputs`, `FragmentOutputs` and the
  `uniforms` buffer, then adds `@group`/`@binding` to textures, samplers and buffers.
- `#define`, `#ifdef`, `#if defined(...)`, `#else` and `#endif` work in both languages. Numeric
  defines become WGSL `const`s.
- Module-scope `const` declarations and helper functions are fine; put helpers above `fn main`.
- Sampling in a vertex shader needs an explicit level: `textureSampleLevel(t, tSampler, uv, 0.0)`.
- In GLSL, start fragment shaders with `precision highp float;` for WebGL.

## Uniforms Babylon sets for you

When listed in `uniforms`, Babylon updates `world`, `worldView`, `worldViewProjection`, `view`,
`projection`, `viewProjection` and `cameraPosition` every draw. Thin instances, bones and morph
targets need the matching Babylon include files in your shader; see the instancing example below.

Setters: `setFloat`, `setInt`, `setUInt`, `setFloats`, `setVector2`, `setVector3`, `setVector4`,
`setColor3`, `setColor4`, `setMatrix`, `setArray3`, `setTexture`, `setUniformBuffer` and, on
WebGPU, `setStorageBuffer`. `setTexture` adds the name to `samplers` itself.

`material.setDefine("WAVES", true)` adds `#define WAVES`, `setDefine("COUNT", "4")` adds
`#define COUNT 4`, and `setDefine("WAVES", false)` removes it. Each change recompiles the shader.

For transparency, pass `needAlphaBlending: true` in the options (or set `material.alpha < 1`).
`needAlphaTesting: true` marks the material as alpha-tested; the `discard` is yours to write.

## Custom uniform buffers

Group uniforms into a `UniformBuffer` when several materials share them or they change together.
Add members in declaration order; `addUniform` sizes are in floats (1, 2, 3, 4 or 16), and the
buffer applies the std140/WGSL alignment.

```ts
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

const vertexSource = `attribute position : vec3<f32>;
attribute normal : vec3<f32>;
uniform worldViewProjection : mat4x4<f32>;
uniform world : mat4x4<f32>;
varying vNormalW : vec3<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
    vertexOutputs.position = uniforms.worldViewProjection * vec4<f32>(vertexInputs.position, 1.0);
    vertexOutputs.vNormalW = (uniforms.world * vec4<f32>(vertexInputs.normal, 0.0)).xyz;
}`;

const fragmentSource = `varying vNormalW : vec3<f32>;
struct Lighting {
    lightDir : vec3<f32>,
    ambient : f32,
};
var<uniform> lighting : Lighting;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
    let ndl = max(dot(normalize(fragmentInputs.vNormalW), normalize(lighting.lightDir)), lighting.ambient);
    fragmentOutputs.color = vec4<f32>(vec3<f32>(ndl), 1.0);
}`;

export function createLitMaterial(scene: Scene): ShaderMaterial {
    const lighting = new UniformBuffer(scene.getEngine(), undefined, undefined, "lighting");
    lighting.addUniform("lightDir", 3);
    lighting.addUniform("ambient", 1);
    lighting.updateVector3("lightDir", new Vector3(0.3, 1, 0.2));
    lighting.updateFloat("ambient", 0.15);
    lighting.update(); // creates the GPU buffer; call update() again after later changes

    const material = new ShaderMaterial("lit", scene, { vertexSource, fragmentSource }, {
        attributes: ["position", "normal"],
        uniforms: ["worldViewProjection", "world"],
        uniformBuffers: ["lighting"],
        shaderLanguage: ShaderLanguage.WGSL,
    });
    material.setUniformBuffer("lighting", lighting);
    material.onDisposeObservable.add(() => lighting.dispose());
    return material;
}
```

The buffer name passed to `setUniformBuffer` must match the WGSL variable (`var<uniform> lighting`)
or the GLSL block name (`uniform lighting { vec3 lightDir; float ambient; };`, whose members are
read by bare name).

## Scene and Mesh uniform buffers and instancing

Babylon's own uniform buffers give the view-projection matrix and the mesh world matrix without
per-material uniforms. Import each include module you reference:

```ts
import "@babylonjs/core/ShadersWGSL/ShadersInclude/instancesDeclaration";
import "@babylonjs/core/ShadersWGSL/ShadersInclude/instancesVertex";
import "@babylonjs/core/ShadersWGSL/ShadersInclude/meshUboDeclaration";
import "@babylonjs/core/ShadersWGSL/ShadersInclude/sceneUboDeclaration";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Scene } from "@babylonjs/core/scene";

export function createInstancedMaterial(scene: Scene): ShaderMaterial {
    return new ShaderMaterial("instanced", scene, {
        vertexSource: `#include<sceneUboDeclaration>
#include<meshUboDeclaration>
#include<instancesDeclaration>
attribute position : vec3<f32>;
varying vColor : vec3<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
#include<instancesVertex>
    let worldPos = finalWorld * vec4<f32>(vertexInputs.position, 1.0);
    vertexOutputs.position = scene.viewProjection * worldPos;
    vertexOutputs.vColor = fract(worldPos.xyz);
}`,
        fragmentSource: `varying vColor : vec3<f32>;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
    fragmentOutputs.color = vec4<f32>(fragmentInputs.vColor, 1.0);
}`,
    }, {
        attributes: ["position"],
        uniforms: [],
        uniformBuffers: ["Scene", "Mesh"],
        shaderLanguage: ShaderLanguage.WGSL,
    });
}
```

- `scene.viewProjection`, `scene.view`, `scene.projection` and `scene.vEyePosition` come from
  `sceneUboDeclaration`; `mesh.world` and `mesh.visibility` from `meshUboDeclaration`.
- `instancesVertex` defines `finalWorld`. It works for plain meshes, instances and thin instances;
  ShaderMaterial adds the `INSTANCES`/`THIN_INSTANCES` defines and `world0..3` attributes itself.
  Without `meshUboDeclaration`, list `"world"` in `uniforms` instead of using `"Mesh"`.
- GLSL uses the same include names from `@babylonjs/core/Shaders/ShadersInclude/...`.
- Instead of static imports, you can pass `extraInitializationsAsync: async () => { await import(...); }`
  in the options to load includes lazily.

## Storage buffers in a ShaderMaterial (WebGPU only)

Declare `var<storage, read> name : array<...>;` in the WGSL, list the name in `storageBuffers` and
call `material.setStorageBuffer("name", storageBuffer)`. Vertex shaders may only read storage
buffers. See `compute.md` for a compute shader that fills one.

## A complete GLSL ShaderMaterial for WebGL

```ts
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import type { Scene } from "@babylonjs/core/scene";

const vertexSource = `precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main(void) {
    gl_Position = worldViewProjection * vec4(position, 1.0);
    vUV = uv;
}`;

const fragmentSource = `precision highp float;
varying vec2 vUV;
uniform sampler2D albedo;
uniform float exposure;
void main(void) {
    gl_FragColor = vec4(texture2D(albedo, vUV).rgb * exposure, 1.0);
}`;

export function createTexturedGlslMaterial(scene: Scene, albedo: BaseTexture): ShaderMaterial {
    const material = new ShaderMaterial("textured", scene, { vertexSource, fragmentSource }, {
        attributes: ["position", "uv"],
        uniforms: ["worldViewProjection", "exposure"],
        samplers: ["albedo"],
    });
    material.setTexture("albedo", albedo);
    material.setFloat("exposure", 1.0);
    return material;
}
```

`shaderLanguage` defaults to GLSL. Babylon converts this ES 1.0-style GLSL for WebGL2.
