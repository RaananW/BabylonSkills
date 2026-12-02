# GLSL → WGSL reference for Shadertoy ports

Every WGSL form below was validated with a WGSL compiler. Use it together with the main table in
SKILL.md.

## Types and declarations

| GLSL | WGSL | Notes |
|---|---|---|
| `float`, `int`, `uint`, `bool` | `f32`, `i32`, `u32`, `bool` | |
| `vec2/3/4`, `ivec2`, `uvec3`, `bvec2` | `vec2f/vec3f/vec4f`, `vec2i`, `vec3u`, `vec2<bool>` | |
| `mat2`, `mat3`, `mat4` | `mat2x2f`, `mat3x3f`, `mat4x4f` | Column-major in both. |
| `vec3(1.0)` | `vec3f(1.0)` | Splat works the same. |
| `vec4(v.xyz, 1.0)` | `vec4f(v.xyz, 1.0)` | |
| `mat3(m4)` | `mat3x3f(m4[0].xyz, m4[1].xyz, m4[2].xyz)` | No matrix-from-matrix truncation. |
| `float x = 1;` | `let x: f32 = 1;` | Literals convert; typed variables don't (`f32(i)`). |
| `float a[3] = float[](1.0, 2.0, 3.0);` | `var a = array<f32, 3>(1.0, 2.0, 3.0);` | Use `var` when indexing with a runtime value. |
| `struct Ray { vec3 o; vec3 d; };` | `struct Ray { o: vec3f, d: vec3f }` | Construct with `Ray(o, d)` in both. |
| Global mutable `float seed;` | `var<private> seed: f32;` | |
| `const float PI = 3.14159;` / `#define PI 3.14159` | `const PI = 3.14159;` | Function-like macros become functions. |
| `#define` / `#ifdef` switches | `const` values and plain `if` | No preprocessor. |
| Overloaded functions (`hash(float)`, `hash(vec2)`) | Distinct names (`hash1`, `hash2`) | WGSL has no user overloading. |

## Functions and control flow

| GLSL | WGSL | Notes |
|---|---|---|
| `void f(inout vec2 p)` | `fn f(p: ptr<function, vec2f>)`, read `*p`, write `*p = ...`, call `f(&p)` | Or return the new value. |
| Assigning to a parameter | `var q = p;` first | Parameters are immutable. |
| `c ? a : b` | `select(b, a, c)` | Both sides are evaluated. |
| `mix(a, b, bvec)` | `select(a, b, bvec)` | Component-wise. |
| `for (int i = 0; i < N; i++)` | `for (var i = 0; i < N; i++)` | |
| `while (c) { ... }` | `while c { ... }` | Parentheses optional. |
| `do { ... } while (c);` | `loop { ...; continuing { break if !c; } }` | |
| `break`, `continue`, `return`, `discard` | Same | |
| `if (x) y;` | `if x { y; }` | Braces are required. |

## Operators and builtins

| GLSL | WGSL | Notes |
|---|---|---|
| `mod(x, y)` | `x - y * floor(x / y)` | `%` truncates toward zero. |
| `atan(y, x)` | `atan2(y, x)` | |
| `inversesqrt`, `dFdx`, `dFdy`, `fwidth` | `inverseSqrt`, `dpdx`, `dpdy`, `fwidth` | |
| `lessThan(a, b)`, `equal(a, b)` | `a < b`, `a == b` | Vector comparisons return `vec<bool>`. |
| `a == b` on vectors (one bool) | `all(a == b)` | |
| `any`, `all`, `not(b)` | `any`, `all`, `!b` | |
| `floatBitsToUint(x)`, `uintBitsToFloat(u)` | `bitcast<u32>(x)`, `bitcast<f32>(u)` | |
| `>>`, `<<`, `&`, `\|`, `^` | Same | Shift amounts are `u32`: `u >> 1u`. |
| `inverse(m)` | No builtin | Write it out, or pass the inverse as a uniform. |
| `transpose`, `determinant`, `cross`, `dot`, `reflect`, `refract`, `normalize`, `length`, `distance` | Same | |
| `fract`, `floor`, `ceil`, `trunc`, `abs`, `sign`, `step`, `clamp`, `mix`, `smoothstep`, `pow`, `exp`, `exp2`, `log`, `log2`, `sqrt`, `min`, `max`, `sin`, `cos`, `tan` | Same | |
| `round` | `round` | WGSL rounds halves to even. |

## Textures

| GLSL | WGSL | Notes |
|---|---|---|
| `uniform sampler2D iChannel0;` | `var iChannel0: texture_2d<f32>;` + `var iChannel0Sampler: sampler;` | Two bindings; see SKILL.md section 4. |
| `texture(iChannel0, uv)` | `textureSample(iChannel0, iChannel0Sampler, uv)` | Only in uniform control flow. |
| `textureLod(iChannel0, uv, lod)` | `textureSampleLevel(iChannel0, iChannel0Sampler, uv, lod)` | Allowed anywhere. |
| `texture(iChannel0, uv, bias)` | `textureSampleBias(iChannel0, iChannel0Sampler, uv, bias)` | Uniform control flow. |
| `textureGrad(...)` | `textureSampleGrad(...)` | |
| `texelFetch(iChannel0, ivec2(p), 0)` | `textureLoad(iChannel0, vec2i(p), 0)` | |
| `textureSize(iChannel0, 0)`, `iChannelResolution[0]` | `vec2f(textureDimensions(iChannel0))` | |

## Shadertoy inputs

| Shadertoy | Lite port |
|---|---|
| `iResolution` | `vec3f(canvas.width, canvas.height, 1)` written in `update` |
| `iTime`, `iTimeDelta` | Accumulate `deltaMs / 1000` in `update` |
| `iFrame` | `i32` counter in `update` |
| `iMouse` | Pointer events converted to backing-store pixels, origin bottom-left |
| `iDate` | `vec4f(d.getFullYear(), d.getMonth(), d.getDate(), secondsSinceMidnight)` from a JavaScript `Date`, computed in `update` |
| `fragCoord` | `vec2f(input.position.x, iResolution.y - input.position.y)` |
| `fragColor` | Return value of `effectFragment` |
| Buffer A–D, Cubemap and Sound tabs | Not covered by this skill |
