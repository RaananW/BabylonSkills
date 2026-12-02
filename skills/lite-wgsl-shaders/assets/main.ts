import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createEngine,
    createSceneContext,
    createShaderMaterial,
    createSphere,
    onBeforeRender,
    registerScene,
    setShaderFloat,
    startEngine,
    wgsl,
} from "@babylonjs/lite";

const vertexSource = wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
}

@vertex fn mainVertex(input: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.position = shaderSystem.worldViewProjection * vec4f(input.position, 1.0);
    out.normal = normalize(input.normal);
    return out;
}`;

const fragmentSource = wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
}

@fragment fn mainFragment(input: VertexOutput) -> @location(0) vec4f {
    let lightDirection = normalize(vec3f(0.35, 0.8, 0.45));
    let diffuse = 0.25 + 0.75 * max(dot(normalize(input.normal), lightDirection), 0.0);
    let pulse = 0.5 + 0.5 * sin(shaderUniforms.time);
    let color = mix(vec3f(0.04, 0.25, 0.95), vec3f(1.0, 0.12, 0.04), pulse);
    return vec4f(color * diffuse, 1.0);
}`;

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.015, g: 0.02, b: 0.06, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.4, 4, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);

    const material = createShaderMaterial({
        name: "animated-wgsl",
        vertexSource,
        fragmentSource,
        attributes: ["position", "normal"],
        uniforms: ["worldViewProjection", { name: "time", type: "f32" }],
    });

    const sphere = createSphere(engine, { diameter: 2, segments: 48 });
    sphere.material = material;
    addToScene(scene, sphere);

    let time = 0;
    onBeforeRender(scene, (deltaMs) => {
        time += deltaMs * 0.001;
        setShaderFloat(material, "time", time);
        sphere.rotation.y += deltaMs * 0.00025;
    });

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);
