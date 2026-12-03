import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Engine } from "@babylonjs/core/Engines/engine";
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Scene } from "@babylonjs/core/scene";

// The same shader in both languages, registered under one name. ShaderMaterial looks up
// `<name>VertexShader` and `<name>FragmentShader` in the store that matches its shaderLanguage.

ShaderStore.ShadersStoreWGSL["waveVertexShader"] = /* wgsl */ `
attribute position : vec3<f32>;
attribute uv : vec2<f32>;

uniform world : mat4x4<f32>;
uniform worldViewProjection : mat4x4<f32>;
uniform time : f32;

varying vUV : vec2<f32>;
varying vNormalW : vec3<f32>;

const AMPLITUDE : f32 = 0.2;
const FREQUENCY : f32 = 3.0;

@vertex
fn main(input : VertexInputs) -> FragmentInputs {
    var p = vertexInputs.position;
    let phase = p.x * FREQUENCY + uniforms.time * 2.0;
    p.y += AMPLITUDE * sin(phase);
    let slope = AMPLITUDE * FREQUENCY * cos(phase);
    vertexOutputs.position = uniforms.worldViewProjection * vec4<f32>(p, 1.0);
    vertexOutputs.vUV = vertexInputs.uv;
    vertexOutputs.vNormalW = normalize((uniforms.world * vec4<f32>(-slope, 1.0, 0.0, 0.0)).xyz);
}
`;

ShaderStore.ShadersStoreWGSL["waveFragmentShader"] = /* wgsl */ `
varying vUV : vec2<f32>;
varying vNormalW : vec3<f32>;

uniform tint : vec3<f32>;
uniform lightDirection : vec3<f32>;

var checkerSampler : sampler;
var checker : texture_2d<f32>;

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
    let base = textureSample(checker, checkerSampler, fragmentInputs.vUV * 8.0).rgb;
    let diffuse = max(dot(normalize(fragmentInputs.vNormalW), normalize(uniforms.lightDirection)), 0.0);
    fragmentOutputs.color = vec4<f32>(base * uniforms.tint * (0.25 + 0.75 * diffuse), 1.0);
}
`;

ShaderStore.ShadersStore["waveVertexShader"] = /* glsl */ `
precision highp float;

attribute vec3 position;
attribute vec2 uv;

uniform mat4 world;
uniform mat4 worldViewProjection;
uniform float time;

varying vec2 vUV;
varying vec3 vNormalW;

const float AMPLITUDE = 0.2;
const float FREQUENCY = 3.0;

void main(void) {
    vec3 p = position;
    float phase = p.x * FREQUENCY + time * 2.0;
    p.y += AMPLITUDE * sin(phase);
    float slope = AMPLITUDE * FREQUENCY * cos(phase);
    gl_Position = worldViewProjection * vec4(p, 1.0);
    vUV = uv;
    vNormalW = normalize((world * vec4(-slope, 1.0, 0.0, 0.0)).xyz);
}
`;

ShaderStore.ShadersStore["waveFragmentShader"] = /* glsl */ `
precision highp float;

varying vec2 vUV;
varying vec3 vNormalW;

uniform vec3 tint;
uniform vec3 lightDirection;
uniform sampler2D checker;

void main(void) {
    vec3 base = texture2D(checker, vUV * 8.0).rgb;
    float diffuse = max(dot(normalize(vNormalW), normalize(lightDirection)), 0.0);
    gl_FragColor = vec4(base * tint * (0.25 + 0.75 * diffuse), 1.0);
}
`;

/** WebGPU when the browser has an adapter, WebGL2 otherwise. */
export async function createBabylonEngine(canvas: HTMLCanvasElement): Promise<AbstractEngine> {
    if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
        await engine.initAsync();
        return engine;
    }
    return new Engine(canvas, true, { adaptToDeviceRatio: true });
}

/** Builds the wave material in the language the engine compiles natively. */
export function createWaveMaterial(scene: Scene): ShaderMaterial {
    const shaderLanguage = scene.getEngine().isWebGPU ? ShaderLanguage.WGSL : ShaderLanguage.GLSL;
    const material = new ShaderMaterial("wave", scene, "wave", {
        attributes: ["position", "uv"],
        uniforms: ["world", "worldViewProjection", "time", "tint", "lightDirection"],
        samplers: ["checker"],
        shaderLanguage,
    });

    // A procedural 2x2 checker; NEAREST keeps the squares sharp when the UVs repeat it.
    const pixels = new Uint8Array([235, 235, 235, 255, 60, 70, 90, 255, 60, 70, 90, 255, 235, 235, 235, 255]);
    const checker = RawTexture.CreateRGBATexture(pixels, 2, 2, scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);
    // RawTexture defaults to CLAMP addressing; tiling with `vUV * 8.0` needs WRAP.
    checker.wrapU = Texture.WRAP_ADDRESSMODE;
    checker.wrapV = Texture.WRAP_ADDRESSMODE;
    material.setTexture("checker", checker);
    material.setColor3("tint", new Color3(0.35, 0.75, 1.0));
    material.setVector3("lightDirection", new Vector3(0.4, 1.0, 0.3));
    material.setFloat("time", 0);
    return material;
}

/** Starts the scene and returns a function that tears it down. */
export async function startApp(canvas: HTMLCanvasElement): Promise<() => void> {
    const engine = await createBabylonEngine(canvas);
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.06, 0.07, 0.09, 1);

    const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 3, 5, Vector3.Zero(), scene);
    camera.attachControl(canvas, true);

    const ground = CreateGround("waves", { width: 3, height: 3, subdivisions: 96 }, scene);
    const material = createWaveMaterial(scene);
    ground.material = material;

    let elapsed = 0;
    scene.onBeforeRenderObservable.add(() => {
        elapsed += engine.getDeltaTime() / 1000;
        material.setFloat("time", elapsed);
    });

    engine.runRenderLoop(() => scene.render());
    const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);

    return () => {
        resizeObserver.disconnect();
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
