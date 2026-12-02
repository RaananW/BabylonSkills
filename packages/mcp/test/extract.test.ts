import { describe, expect, it } from "vitest";
import { extractLiteShaders } from "../src/extract.ts";

describe("extractLiteShaders", () => {
    it("reads literal options, const references and wgsl-tagged templates", () => {
        const code = [
            'import { createShaderMaterial, createComputeShader, createEffectWrapper, wgsl } from "@babylonjs/lite";',
            "const ATTRS = [\"position\"] as const;",
            "const vs = wgsl`@vertex fn mainVertex() {}`;",
            "const material = createShaderMaterial({",
            "    vertexSource: vs,",
            '    fragmentSource: "@fragment fn mainFragment() {}",',
            "    attributes: ATTRS,",
            "    uniforms: [\"world\", { name: \"tint\", type: \"vec4<f32>\" }],",
            "    defines: { LEVELS: 3, SMOOTH: true },",
            "    needAlphaBlending: someRuntimeFlag,",
            "});",
            'setShaderAttributeFormats(material, { position: "float32x4" });',
            "createComputeShader(engine, { computeSource: `@compute @workgroup_size(1) fn go() {}`, entryPoint: \"go\" });",
            "lite.createEffectWrapper(engine, { fragmentWGSL: `x` });",
        ].join("\n");
        const { shaders, skipped } = extractLiteShaders(code);
        expect(skipped).toEqual([]);
        expect(shaders.map((s) => [s.kind, s.line])).toEqual([
            ["shader-material", 4],
            ["compute", 13],
            ["effect", 14],
        ]);
        expect(shaders[0]!.input).toEqual({
            vertexSource: "@vertex fn mainVertex() {}",
            fragmentSource: "@fragment fn mainFragment() {}",
            attributes: ["position"],
            uniforms: ["world", { name: "tint", type: "vec4<f32>" }],
            defines: { LEVELS: 3, SMOOTH: true },
            attributeFormats: { position: "float32x4" },
        });
        // Locations point at the first character inside the literal, through the const.
        expect(shaders[0]!.locations).toEqual({ vertexSource: { line: 3, column: 17, exact: true }, fragmentSource: { line: 6, column: 22, exact: true } });
        expect(shaders[1]!.input).toEqual({ computeSource: "@compute @workgroup_size(1) fn go() {}", entryPoint: "go" });
    });

    it("follows import aliases, namespace imports and compute binding helpers", () => {
        const code = [
            'import { createShaderMaterial as makeMaterial, createComputeShader, computeStorageBufferBinding as storage, wgsl as shader } from "@babylonjs/lite";',
            'import * as lite from "@babylonjs/lite";',
            "makeMaterial({ vertexSource: shader`v`, fragmentSource: 'f', attributes: [] });",
            "lite.createEffectWrapper(engine, { fragmentWGSL: 'e', bindings: [{ kind: 'uniform', binding: 0 }] });",
            "createComputeShader(engine, { computeSource: 'c', bindings: [storage('data', { group: 0, binding: 0 })] });",
            "createComputeShader(engine, { computeSource: 'c', bindings: [makeBindings()] });",
        ].join("\n");
        const { shaders, skipped } = extractLiteShaders(code);
        expect(shaders.map((s) => s.input)).toEqual([
            { vertexSource: "v", fragmentSource: "f", attributes: [] },
            { fragmentWGSL: "e", bindings: [{ kind: "uniform", binding: 0 }] },
            { computeSource: "c", bindings: [{ helper: "computeStorageBufferBinding", name: "data", options: { group: 0, binding: 0 } }] },
        ]);
        expect(skipped).toEqual([{ call: "createComputeShader", line: 6, reason: "`bindings` is not a static value" }]);
    });

    it("skips what it can't read statically", () => {
        const code = [
            "createShaderMaterial({ vertexSource: `${a}`, fragmentSource: '', attributes: [] });",
            "createShaderMaterial({ vertexSource: '', fragmentSource: '', attributes: names });",
            "createShaderMaterial({ ...base, vertexSource: '', fragmentSource: '', attributes: [] });",
            "createComputeShader(engine, options);",
            "createEffectWrapper(engine, { vertexWGSL: '' });",
            "let source = '';",
            "createComputeShader(engine, { computeSource: source });",
        ].join("\n");
        expect(extractLiteShaders(code).skipped.map((s) => `${s.line}: ${s.reason}`)).toEqual([
            "1: `vertexSource` is not a string literal without ${} interpolation",
            "2: `attributes` is not a static value",
            "3: its options use a spread (`...`)",
            "4: its options are not an object literal",
            "5: `fragmentWGSL` is missing",
            "7: `computeSource` is not a string literal without ${} interpolation",
        ]);
    });

    it("skips shader materials when a prelude extension is enabled", () => {
        const code = "enableShaderMaterialFinalColor();\ncreateShaderMaterial({ vertexSource: '', fragmentSource: '', attributes: [] });";
        expect(extractLiteShaders(code).skipped[0]?.reason).toMatch(/enableShaderMaterialFinalColor\(\) adds prelude helpers/);
    });

    it("marks positions approximate when the literal has escapes", () => {
        const { shaders } = extractLiteShaders("createEffectWrapper(engine, { fragmentWGSL: `a\\tb` });");
        expect(shaders[0]!.locations.fragmentWGSL!.exact).toBe(false);
        expect(shaders[0]!.input).toEqual({ fragmentWGSL: "a\tb" });
    });
});
