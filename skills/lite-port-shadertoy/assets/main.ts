// A Shadertoy-style "Image" shader ported to WGSL and drawn fullscreen by Babylon Lite.
// The original GLSL is shown in SKILL.md. Procedural content only; drag on the canvas to move the rings.
import { createEffectRenderer, createEffectWrapper, createEngine, registerEffectRenderer, setEffectUniforms, startEngine, wgsl } from "@babylonjs/lite";

const fragmentWGSL = wgsl`
struct ShadertoyUniforms {
    iResolution: vec3f, // offset 0 (vec3 aligns to 16 bytes; the next f32 packs into its 4th slot)
    iTime: f32,         // offset 12
    iMouse: vec4f,      // offset 16
    iTimeDelta: f32,    // offset 32
    iFrame: i32,        // offset 36
    pad0: f32,
    pad1: f32,          // struct size 48
}
@group(0) @binding(0) var<uniform> u: ShadertoyUniforms;

// GLSL mod() floors; WGSL % truncates toward zero, which differs for negative values.
fn mod_glsl(x: vec2f, y: f32) -> vec2f {
    return x - y * floor(x / y);
}

fn rot(a: f32) -> mat2x2f {
    let c = cos(a);
    let s = sin(a);
    return mat2x2f(c, -s, s, c); // same column-major argument order as GLSL mat2
}

fn mainImage(fragCoord: vec2f) -> vec4f {
    var uv = (2.0 * fragCoord - u.iResolution.xy) / u.iResolution.y;
    // GLSL: iMouse.z > 0.0 ? a : b  ->  select(b, a, condition)
    let m = select(vec2f(0.0), (2.0 * u.iMouse.xy - u.iResolution.xy) / u.iResolution.y, u.iMouse.z > 0.0);
    uv = uv * rot(0.1 * u.iTime); // GLSL uv *= rot(...): keep the vector-times-matrix order
    var col = vec3f(0.02, 0.03, 0.06) * (1.5 - length(uv));
    for (var i = 0; i < 4; i++) {
        let fi = f32(i);
        let cell = mod_glsl(uv * (fi + 2.0) + m, 1.0) - 0.5;
        let d = length(cell);
        let ring = 1.0 - smoothstep(0.0, 0.03, abs(d - 0.3 + 0.1 * sin(u.iTime + fi)));
        col += ring * (0.5 + 0.5 * cos(u.iTime + fi + vec3f(0.0, 2.0, 4.0)));
    }
    // GLSL col.rg *= ...; WGSL cannot assign to a multi-component swizzle.
    col = vec3f(col.rg * (0.8 + 0.2 * uv.y), col.b);
    return vec4f(col, 1.0);
}

@fragment fn effectFragment(input: EffectVertexOutput) -> @location(0) vec4f {
    // Shadertoy's fragCoord starts at the bottom-left; @builtin(position) starts at the top-left.
    let fragCoord = vec2f(input.position.x, u.iResolution.y - input.position.y);
    return mainImage(fragCoord);
}`;

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    if (!("gpu" in navigator)) {
        document.body.textContent = "This page needs a browser with WebGPU.";
        return;
    }
    const engine = await createEngine(canvas);

    const effect = createEffectWrapper(engine, {
        name: "shadertoy-port",
        fragmentWGSL,
        bindings: [{ name: "shadertoy", binding: 0, kind: "uniform", uniformByteLength: 48 }],
    });

    // One 48-byte buffer with float and int views over the same memory.
    const data = new ArrayBuffer(48);
    const f32 = new Float32Array(data);
    const i32 = new Int32Array(data);

    // iMouse follows Shadertoy: xy = last drag position, z > 0 while the button is held,
    // w > 0 only on the frame of the click. All in backing-store pixels, origin bottom-left.
    const mouse = { x: 0, y: 0, clickX: 0, clickY: 0, down: false, clicked: false };
    const toPixels = (e: PointerEvent): [number, number] => {
        const sx = canvas.width / canvas.clientWidth;
        const sy = canvas.height / canvas.clientHeight;
        return [e.offsetX * sx, canvas.height - e.offsetY * sy];
    };
    canvas.addEventListener("pointerdown", (e) => {
        [mouse.x, mouse.y] = toPixels(e);
        [mouse.clickX, mouse.clickY] = [mouse.x, mouse.y];
        mouse.down = true;
        mouse.clicked = true;
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
        if (mouse.down) [mouse.x, mouse.y] = toPixels(e);
    });
    const release = (): void => {
        mouse.down = false;
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);

    let time = 0;
    let frame = 0;
    const renderer = createEffectRenderer(engine, effect, {
        update(deltaMs) {
            time += deltaMs / 1000;
            f32[0] = canvas.width; // Lite keeps the backing store at CSS size x devicePixelRatio
            f32[1] = canvas.height;
            f32[2] = 1; // pixel aspect ratio
            f32[3] = time;
            f32[4] = mouse.x;
            f32[5] = mouse.y;
            f32[6] = mouse.down ? mouse.clickX : -mouse.clickX;
            f32[7] = mouse.clicked ? mouse.clickY : -mouse.clickY;
            f32[8] = deltaMs / 1000;
            i32[9] = frame++;
            mouse.clicked = false;
            setEffectUniforms(effect, data);
        },
    });
    registerEffectRenderer(renderer);
    await startEngine(engine);
}

main().catch(async (error: unknown) => {
    const { decodeError } = await import("@babylonjs/lite");
    console.error(decodeError(error));
});
