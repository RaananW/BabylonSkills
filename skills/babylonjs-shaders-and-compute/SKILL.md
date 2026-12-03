---
name: babylonjs-shaders-and-compute
description: Write custom GPU code in Babylon.js (@babylonjs/core) - ShaderMaterial in WGSL for WebGPU and GLSL for WebGL with ShaderStore registration, Babylon's WGSL dialect, uniforms, uniform buffers, textures and samplers, built-in includes, MaterialPluginBase injections into PBR and Standard materials, Node Material snippets and JSON, ComputeShader with StorageBuffer, UniformBuffer bindings and readback, and custom PostProcess shaders. Use when a Babylon.js project needs a custom shader or material, a shader that works on both WebGPU and WebGL, code injected into a built-in material, a Node Material Editor graph, GPU compute or a custom fullscreen effect.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-03"
---

# Shaders and compute in Babylon.js

This skill is for projects that already use Babylon.js or need something Lite can't do, such as a
WebGL fallback. For a new WebGPU-only project, use Babylon Lite: `lite-wgsl-shaders` for custom
materials, material plugins and Node Material graphs, `lite-compute` for compute, and
`lite-postprocess` for fullscreen effects.

| Need | Babylon.js | Lite equivalent |
|---|---|---|
| Replace a surface shader | `ShaderMaterial` | `createShaderMaterial` |
| Add code to PBR or Standard shading | `MaterialPluginBase` | material plugins in `lite-wgsl-shaders` |
| Load a Node Material Editor graph | `NodeMaterial.Parse` / `ParseFromSnippetAsync` | `parseNodeMaterialFromSnippet` |
| GPU compute (WebGPU only) | `ComputeShader`, `StorageBuffer` | `createComputeShader` |
| Fullscreen effect | `PostProcess`, `EffectWrapper` | `lite-postprocess` |

## 1. Pick the shader language from the engine

- `WebGPUEngine` compiles WGSL natively. `Engine` (WebGL2) compiles only GLSL.
- On WebGPU, a GLSL shader still works, but its first compile downloads the glslang and twgsl
  converters from the Babylon.js CDN and converts at runtime. Write WGSL for WebGPU.
- A WGSL shader can't run on WebGL. If the app keeps the WebGL2 fallback from
  `babylonjs-getting-started`, write both versions and choose with `engine.isWebGPU`.
- Built-in materials (Standard, PBR) switch languages by themselves. Custom code (ShaderMaterial,
  material plugins, PostProcess) and `NodeMaterial` don't.

## 2. ShaderMaterial in WGSL

Babylon.js preprocesses WGSL. Write this dialect, not a plain WGSL module:

- Declare `attribute name : type;`, `varying name : type;` and `uniform name : type;` lines. Babylon
  generates the vertex input struct, the varyings struct and one uniform buffer for all `uniform`s.
- Read attributes as `vertexInputs.name`, write `vertexOutputs.position` and
  `vertexOutputs.<varying>`, read `fragmentInputs.<varying>` and write `fragmentOutputs.color`.
- Read uniforms as `uniforms.name`. Both stages share them.
- Both entry points are `fn main`: `@vertex fn main(input : VertexInputs) -> FragmentInputs` and
  `@fragment fn main(input : FragmentInputs) -> FragmentOutputs`. Babylon inserts its prologue after
  the first `fn main` it finds and its epilogue plus `return` before the last `}` of the source. So
  don't write the `return`, declare helper functions above `main`, keep `main` last, and don't start
  another function name with `main`.
- Don't write `@group`/`@binding`. Declare `var name : texture_2d<f32>;` and
  `var nameSampler : sampler;` (the texture name plus `Sampler`), then call
  `material.setTexture("name", texture)`.
- `@builtin` values are on the inputs: `vertexInputs.vertexIndex`, `vertexInputs.instanceIndex`,
  `fragmentInputs.position`, `fragmentInputs.frontFacing`.

```ts
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";

const vertexSource = /* wgsl */ `
attribute position : vec3<f32>;
attribute normal : vec3<f32>;

uniform world : mat4x4<f32>;
uniform worldViewProjection : mat4x4<f32>;

varying vNormalW : vec3<f32>;

@vertex
fn main(input : VertexInputs) -> FragmentInputs {
    vertexOutputs.position = uniforms.worldViewProjection * vec4<f32>(vertexInputs.position, 1.0);
    vertexOutputs.vNormalW = normalize((uniforms.world * vec4<f32>(vertexInputs.normal, 0.0)).xyz);
}`;

const fragmentSource = /* wgsl */ `
varying vNormalW : vec3<f32>;

uniform tint : vec3<f32>;
uniform time : f32;

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
    let light = max(dot(normalize(fragmentInputs.vNormalW), vec3<f32>(0.0, 1.0, 0.0)), 0.2);
    let pulse = 0.75 + 0.25 * sin(uniforms.time * 3.0);
    fragmentOutputs.color = vec4<f32>(uniforms.tint * light * pulse, 1.0);
}`;

export function createPulseMaterial(scene: Scene): ShaderMaterial {
    const material = new ShaderMaterial("pulse", scene, { vertexSource, fragmentSource }, {
        attributes: ["position", "normal"],
        uniforms: ["world", "worldViewProjection", "tint", "time"],
        shaderLanguage: ShaderLanguage.WGSL,
    });
    material.setColor3("tint", new Color3(1, 0.4, 0.1));
    let time = 0;
    scene.onBeforeRenderObservable.add(() => {
        time += scene.getEngine().getDeltaTime() / 1000;
        material.setFloat("time", time);
    });
    return material;
}
```

- List every attribute and uniform in the options. The defaults are
  `["position", "normal", "uv"]` and `["worldViewProjection"]`, and passing a list replaces them.
- Babylon sets `world`, `worldView`, `worldViewProjection`, `view`, `projection`,
  `viewProjection` and `cameraPosition` when they are listed. Set everything else with
  `setFloat`, `setInt`, `setVector3`, `setColor3`, `setMatrix`, `setTexture` and so on.
- Instead of inline `{ vertexSource, fragmentSource }`, you can register code in
  `ShaderStore.ShadersStoreWGSL["<name>VertexShader"]` and `["<name>FragmentShader"]` and pass
  `"<name>"`. GLSL goes in `ShaderStore.ShadersStore` under the same keys.
- Built-in includes such as `#include<sceneUboDeclaration>` resolve only when their module is
  imported, for example `import "@babylonjs/core/ShadersWGSL/ShadersInclude/sceneUboDeclaration";`.
  Otherwise Babylon tries to download the include file from a relative URL and the shader fails.
- A WGSL compile error doesn't make `material.isReady()` false. Babylon logs it as a
  "WebGPU uncaptured error" warning with the compiler message, so watch the console.

[references/shader-material.md](references/shader-material.md) covers textures, uniform buffers,
the Scene/Mesh includes, instancing, storage buffers, defines and the full GLSL translation.

## 3. Ship WGSL and GLSL together

[assets/main.ts](assets/main.ts) is a complete scene: a WGSL wave material on WebGPU and the GLSL
version on WebGL2, both registered under one name. The pattern:

```ts
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Scene } from "@babylonjs/core/scene";

ShaderStore.ShadersStoreWGSL["flatVertexShader"] = `attribute position : vec3<f32>;
uniform worldViewProjection : mat4x4<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
    vertexOutputs.position = uniforms.worldViewProjection * vec4<f32>(vertexInputs.position, 1.0);
}`;
ShaderStore.ShadersStoreWGSL["flatFragmentShader"] = `uniform color : vec3<f32>;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
    fragmentOutputs.color = vec4<f32>(uniforms.color, 1.0);
}`;
ShaderStore.ShadersStore["flatVertexShader"] = `precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
void main(void) {
    gl_Position = worldViewProjection * vec4(position, 1.0);
}`;
ShaderStore.ShadersStore["flatFragmentShader"] = `precision highp float;
uniform vec3 color;
void main(void) {
    gl_FragColor = vec4(color, 1.0);
}`;

export function createFlatMaterial(scene: Scene): ShaderMaterial {
    return new ShaderMaterial("flat", scene, "flat", {
        attributes: ["position"],
        uniforms: ["worldViewProjection", "color"],
        shaderLanguage: scene.getEngine().isWebGPU ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
    });
}
```

Keep the uniform, attribute, varying and texture names identical in both versions so the
TypeScript side (`setFloat`, `setTexture`) doesn't change. In GLSL a texture is `uniform sampler2D
name;` with no separate sampler.

## 4. Inject code into PBR or Standard materials

Subclass `MaterialPluginBase`. Override `isCompatible`: the default accepts only GLSL, and on a
WebGPU engine built-in materials use WGSL, so adding a GLSL-only plugin throws.

```ts
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import type { Material } from "@babylonjs/core/Materials/material";
import type { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { Color3 } from "@babylonjs/core/Maths/math.color";

export class TintPlugin extends MaterialPluginBase {
    public tint = new Color3(1, 0.6, 0.3);
    private _isEnabled = false;

    constructor(material: Material) {
        super(material, "Tint", 200, { TINT: false });
    }

    get isEnabled(): boolean {
        return this._isEnabled;
    }
    set isEnabled(value: boolean) {
        if (this._isEnabled === value) return;
        this._isEnabled = value;
        this.markAllDefinesAsDirty();
        this._enable(value);
    }

    override getClassName(): string {
        return "TintPlugin";
    }
    override isCompatible(shaderLanguage: ShaderLanguage): boolean {
        return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
    }
    override prepareDefines(defines: MaterialDefines): void {
        defines["TINT"] = this._isEnabled;
    }
    override getUniforms(shaderLanguage = ShaderLanguage.GLSL) {
        return {
            ubo: [{ name: "tint", size: 3, type: "vec3" }],
            // GLSL declaration for engines without uniform buffers; WGSL gets its declaration from `ubo`.
            fragment: shaderLanguage === ShaderLanguage.GLSL ? "#ifdef TINT\nuniform vec3 tint;\n#endif" : "",
        };
    }
    override bindForSubMesh(uniformBuffer: UniformBuffer): void {
        if (this._isEnabled) uniformBuffer.updateColor3("tint", this.tint);
    }
    override getCustomCode(shaderType: string, shaderLanguage = ShaderLanguage.GLSL): { [pointName: string]: string } | null {
        if (shaderType !== "fragment") return null;
        return shaderLanguage === ShaderLanguage.WGSL
            ? { CUSTOM_FRAGMENT_MAIN_END: "#ifdef TINT\nfragmentOutputs.color = vec4f(fragmentOutputs.color.rgb * uniforms.tint, fragmentOutputs.color.a);\n#endif" }
            : { CUSTOM_FRAGMENT_MAIN_END: "#ifdef TINT\ngl_FragColor.rgb *= tint;\n#endif" };
    }
}
```

Use it with `const plugin = new TintPlugin(pbrMaterial); plugin.isEnabled = true;`.

- Each key of `getCustomCode` is an injection point: the code goes before
  `#define <POINT>` in the material's shader. `CUSTOM_FRAGMENT_DEFINITIONS` (helper functions),
  `CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR` and `CUSTOM_FRAGMENT_MAIN_END` exist in Standard and PBR, in
  both languages. Before `CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR` the final color is `color` in
  StandardMaterial and `finalColor` in PBRMaterial.
- Uniforms listed in `ubo` join the material's uniform buffer. Read them as `uniforms.<name>` in
  WGSL and by bare name in GLSL; update them in `bindForSubMesh`.
- Gate the code with a define the plugin owns, and call `markAllDefinesAsDirty()` when it changes.

## 5. Node Material graphs

```ts
import "@babylonjs/core/Materials/colorCurves"; // Parse throws without it when the JSON has image processing
import "@babylonjs/core/Materials/Node/Blocks/allBlocks";
import { NodeMaterial } from "@babylonjs/core/Materials/Node/nodeMaterial";
import type { Scene } from "@babylonjs/core/scene";

NodeMaterial.UseNativeShaderLanguageOfEngine = true; // WGSL on WebGPU, GLSL on WebGL

export async function loadNodeMaterial(scene: Scene, snippetId: string): Promise<NodeMaterial> {
    return await NodeMaterial.ParseFromSnippetAsync(snippetId, scene);
}

export function parseNodeMaterial(scene: Scene, json: object): NodeMaterial {
    return NodeMaterial.Parse(json, scene); // already built
}
```

- Parsing creates blocks by class name. A block class that isn't imported is skipped silently and
  the graph breaks. `Materials/Node/Blocks/allBlocks` registers them all; import the individual
  block modules instead to save bundle size.
- `NodeMaterial` defaults to GLSL even on WebGPU. Set `UseNativeShaderLanguageOfEngine`, or pass
  `ShaderLanguage.WGSL` as the fourth argument of `Parse` or `{ shaderLanguage }` as the eighth of
  `ParseFromSnippetAsync`.
- `ParseFromSnippetAsync` fetches from the Babylon.js snippet server. Use `Parse` with JSON you
  ship for offline apps. Lite loads the same snippets and JSON; see `lite-wgsl-shaders`.

## 6. Compute shaders (WebGPU only)

```ts
import "@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader";
import { StorageBuffer } from "@babylonjs/core/Buffers/storageBuffer";
import { ComputeShader } from "@babylonjs/core/Compute/computeShader";
import type { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";

const scaleSource = /* wgsl */ `
struct Params {
    count : u32,
    scale : f32,
};

@group(0) @binding(0) var<uniform> params : Params;
@group(0) @binding(1) var<storage, read> src : array<f32>;
@group(0) @binding(2) var<storage, read_write> dst : array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id : vec3<u32>) {
    let i = id.x;
    if (i >= params.count) {
        return;
    }
    dst[i] = src[i] * params.scale;
}`;

export async function scaleOnGpu(engine: WebGPUEngine, input: Float32Array, scale: number): Promise<Float32Array> {
    if (!engine.getCaps().supportComputeShaders) throw new Error("Compute shaders need a WebGPU engine.");
    const shader = new ComputeShader("scale", engine, { computeSource: scaleSource }, {
        bindingsMapping: {
            params: { group: 0, binding: 0 },
            src: { group: 0, binding: 1 },
            dst: { group: 0, binding: 2 },
        },
    });

    const params = new UniformBuffer(engine, undefined, undefined, "params");
    params.addUniform("count", 1); // same order as the WGSL struct
    params.addUniform("scale", 1);
    params.updateUInt("count", input.length);
    params.updateFloat("scale", scale);
    params.update();

    const src = new StorageBuffer(engine, input.byteLength);
    src.update(input);
    const dst = new StorageBuffer(engine, input.byteLength);

    shader.setUniformBuffer("params", params);
    shader.setStorageBuffer("src", src);
    shader.setStorageBuffer("dst", dst);
    await shader.dispatchWhenReady(Math.ceil(input.length / 64));

    // noDelay = true flushes now; otherwise read() waits for the end of the next rendered frame.
    const result = await dst.read(0, input.byteLength, new Float32Array(input.length), true);
    params.dispose();
    src.dispose();
    dst.dispose();
    return result as Float32Array;
}
```

- Import `Engines/WebGPU/Extensions/engine.computeShader` once. Without it, `new ComputeShader`
  throws "engine.createComputeContext is not a function". On WebGL, `supportComputeShaders` is
  false and the constructor only logs an error.
- Compute WGSL is plain WGSL with explicit `@group`/`@binding`. `bindingsMapping` must name every
  binding you set, with the same group and binding numbers.
- The pipeline layout is derived from the shader, so a binding the entry point never uses doesn't
  exist and setting it fails validation. Use every binding, or pass
  `useExplicitComputePipelineLayout: true`.
- `dispatch(x, y, z)` returns `false` (and does nothing) until the shader and resources are ready;
  `dispatchWhenReady` waits. Counts are workgroups, not threads.
- `ComputeShader` has no `dispose()`; dispose its buffers and textures.

[references/compute.md](references/compute.md) covers storage textures, sampled textures, indirect
dispatch and feeding compute output to a `ShaderMaterial`.

## 7. Custom post-processes, briefly

Register the fragment shader under `<name>FragmentShader` and pass `<name>`. Babylon supplies the
fullscreen vertex shader, the `vUV` varying and the input image as `textureSampler`:

```ts
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { PostProcess } from "@babylonjs/core/PostProcesses/postProcess";

ShaderStore.ShadersStoreWGSL["vignetteFragmentShader"] = `varying vUV : vec2<f32>;
var textureSamplerSampler : sampler;
var textureSampler : texture_2d<f32>;
uniform strength : f32;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
    let color = textureSample(textureSampler, textureSamplerSampler, fragmentInputs.vUV);
    let d = distance(fragmentInputs.vUV, vec2<f32>(0.5));
    fragmentOutputs.color = vec4<f32>(color.rgb * (1.0 - uniforms.strength * d * d), color.a);
}`;

export function addVignette(camera: Camera): PostProcess {
    const postProcess = new PostProcess("vignette", "vignette", {
        camera,
        uniforms: ["strength"],
        shaderLanguage: ShaderLanguage.WGSL, // WebGPU only; register a GLSL version for WebGL
    });
    postProcess.onApplyObservable.add((effect) => effect.setFloat("strength", 1.2));
    return postProcess;
}
```

The GLSL version declares `varying vec2 vUV; uniform sampler2D textureSampler;`. For a fullscreen
pass without a camera, use `EffectWrapper` and `EffectRenderer` from
`@babylonjs/core/Materials/effectRenderer`. In Lite, see `lite-postprocess`.

## Don't

- Don't tile a `RawTexture` (or other procedural texture) by scaling UVs without setting
  `wrapU`/`wrapV` to `Texture.WRAP_ADDRESSMODE`; `RawTexture` defaults to clamp, which smears the edge texel.
- Don't recommend Babylon.js shaders for a new WebGPU-only project; use the Lite skills above.
- Don't give a `WebGPUEngine` GLSL by default, and don't give `Engine` (WebGL) WGSL. Choose with
  `engine.isWebGPU`.
- Don't write plain WGSL for a ShaderMaterial: no `@group`/`@binding`, no hand-written input or
  output structs, no `@location` attributes, no `return` in `main`, and no functions after `main`.
- Don't name a ShaderMaterial texture's sampler anything but `<texture>Sampler`.
- Don't use `#include<...>` without importing the matching `ShadersWGSL/ShadersInclude/...` (or
  `Shaders/ShadersInclude/...` for GLSL) module.
- Don't leave `isCompatible` at its default in a material plugin used on WebGPU.
- Don't parse Node Material JSON or snippets without registering the blocks and color curves.
- Don't create a `ComputeShader` without the `engine.computeShader` extension import or a matching
  `bindingsMapping`, and don't await `StorageBuffer.read()` outside a running render loop without
  `noDelay`.
