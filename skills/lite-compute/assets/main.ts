import {
    addComputeDispatch,
    addTaskAtStart,
    addToScene,
    attachControl,
    computeStorageBufferBinding,
    createArcRotateCamera,
    createComputeBindingSet,
    createComputeDispatch,
    createComputeOneShot,
    createComputeShader,
    createComputeTask,
    createEngine,
    createMeshFromStorageBuffer,
    createSceneContext,
    createShaderMaterial,
    createStorageBuffer,
    readStorageBuffer,
    registerScene,
    setShaderAttributeFormats,
    startEngine,
    wgsl,
} from "@babylonjs/lite";

const computeSource = wgsl`
@group(0) @binding(0) var<storage, read_write> vertices: array<vec4f>;

@compute @workgroup_size(3)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= 3u) {
        return;
    }
    let positions = array<vec4f, 3>(
        vec4f(-1.2, -0.8, 0.0, 0.0),
        vec4f(1.2, -0.8, 0.0, 0.5),
        vec4f(0.0, 1.2, 0.0, 1.0),
    );
    vertices[id.x] = positions[id.x];
}`;

const vertexSource = wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) shade: f32,
}

@vertex fn mainVertex(input: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.position = shaderSystem.worldViewProjection * vec4f(input.position.xyz, 1.0);
    out.shade = input.position.w;
    return out;
}`;

const fragmentSource = wgsl`
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) shade: f32,
}

@fragment fn mainFragment(input: VertexOutput) -> @location(0) vec4f {
    return vec4f(0.1 + input.shade * 0.9, 0.8 - input.shade * 0.5, 1.0, 1.0);
}`;

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.01, g: 0.02, b: 0.06, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2, 4, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);

    const vertices = createStorageBuffer(engine, 3 * 16, {
        writable: true,
        vertex: true,
        label: "computed-triangle",
    });
    const compute = createComputeShader(engine, {
        name: "generate-triangle",
        computeSource,
        bindings: [
            computeStorageBufferBinding("vertices", {
                group: 0,
                binding: 0,
                access: "read-write",
            }),
        ],
    });
    const bindings = createComputeBindingSet(compute, { vertices });
    const dispatch = createComputeDispatch(compute, bindings, { size: { x: 1 } });
    const computeTask = createComputeTask(engine, "generate-triangle");
    addComputeDispatch(computeTask, dispatch);
    const oneShot = createComputeOneShot(computeTask);
    addTaskAtStart(scene, computeTask);

    const material = createShaderMaterial({
        name: "computed-triangle-material",
        vertexSource,
        fragmentSource,
        attributes: ["position"],
        uniforms: ["worldViewProjection"],
        backFaceCulling: false,
    });
    setShaderAttributeFormats(material, { position: "float32x4" });

    const mesh = createMeshFromStorageBuffer(engine, "computed-triangle", {
        storage: vertices,
        indices: new Uint16Array([0, 1, 2]),
        vertexCount: 3,
        arrayStride: 16,
        boundMin: [-1.2, -0.8, 0],
        boundMax: [1.2, 1.2, 0],
    });
    mesh.material = material;
    addToScene(scene, mesh);

    await registerScene(scene);
    await startEngine(engine);
    await oneShot.completion;

    const result = new Float32Array(await readStorageBuffer(vertices));
    canvas.dataset.computedVertexCount = String(result.length / 4);
}

main().catch(console.error);
