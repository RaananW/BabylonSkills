import {
    createEffectRenderer,
    createEffectWrapper,
    createEngine,
    registerEffectRenderer,
    setEffectUniforms,
    startEngine,
    wgsl,
} from "@babylonjs/lite";

const fragmentWGSL = wgsl`
struct EffectParams {
    time: f32,
    p0: f32,
    p1: f32,
    p2: f32,
}

@group(0) @binding(0) var<uniform> params: EffectParams;

@fragment fn effectFragment(input: EffectVertexOutput) -> @location(0) vec4f {
    let uv = input.uv;
    let p = uv * 2.0 - vec2f(1.0);
    let radius = length(p);
    let angle = atan2(p.y, p.x);
    let waves = 0.5 + 0.5 * sin(12.0 * radius - params.time * 2.5 + angle * 3.0);
    let glow = exp(-2.5 * radius);
    var color = mix(vec3f(0.02, 0.05, 0.2), vec3f(0.95, 0.12, 0.75), waves);
    color = color * (0.25 + glow * 1.4);
    return vec4f(color, 1.0);
}`;

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);

    const effect = createEffectWrapper(engine, {
        name: "animated-fullscreen-effect",
        fragmentWGSL,
        bindings: [
            {
                name: "params",
                binding: 0,
                kind: "uniform",
                uniformByteLength: 16,
            },
        ],
    });

    let time = 0;
    const renderer = createEffectRenderer(engine, effect, {
        clear: true,
        update(deltaMs) {
            time += deltaMs * 0.001;
            setEffectUniforms(effect, new Float32Array([time, 0, 0, 0]));
        },
    });
    registerEffectRenderer(renderer);

    await startEngine(engine);
}

main().catch(console.error);
