/**
 * Find WGSL passed to Lite's createShaderMaterial / createComputeShader / createEffectWrapper in TypeScript
 * source, when it can be read without running the code: string or template literals without
 * interpolation (optionally tagged `wgsl`), directly or through a `const` in the same file.
 */
import ts from "typescript";
import type { ComputeInput, EffectInput, LiteShaderKind, ShaderMaterialInput } from "./wgsl.ts";

/** Lite factory -> shader kind, options argument index, the options it needs, and which of them hold WGSL. */
const CALLS: Record<string, { kind: LiteShaderKind; arg: number; needed: string[]; wgsl: string[]; required: string[] }> = {
    createShaderMaterial: {
        kind: "shader-material",
        arg: 0,
        needed: ["name", "vertexSource", "fragmentSource", "attributes", "uniforms", "samplers", "storageBuffers", "defines"],
        wgsl: ["vertexSource", "fragmentSource"],
        required: ["vertexSource", "fragmentSource", "attributes"],
    },
    createComputeShader: {
        kind: "compute",
        arg: 1,
        needed: ["name", "computeSource", "entryPoint", "bindings", "automaticLayout"],
        wgsl: ["computeSource"],
        required: ["computeSource"],
    },
    createEffectWrapper: { kind: "effect", arg: 1, needed: ["name", "fragmentWGSL", "vertexWGSL", "bindings"], wgsl: ["fragmentWGSL", "vertexWGSL"], required: ["fragmentWGSL"] },
};

/** Where a WGSL string literal sits in the TypeScript source. */
export interface WgslLocation {
    /** 1-based line and column of the literal's first character. */
    line: number;
    column: number;
    /** False when the literal has escape sequences, so positions after them are approximate. */
    exact: boolean;
}

export interface ExtractedShader {
    call: string;
    kind: LiteShaderKind;
    /** 1-based line of the call. */
    line: number;
    input: ShaderMaterialInput | ComputeInput | EffectInput;
    locations: Record<string, WgslLocation>;
}

export interface SkippedShader {
    call: string;
    line: number;
    reason: string;
}

const UNKNOWN = Symbol("unknown");
type Value = string | number | boolean | null | Value[] | { [key: string]: Value } | typeof UNKNOWN;

/** How identifiers in this file map to Lite exports: `import { a as b }` and `import * as lite`. */
interface LiteImports {
    named: Map<string, string>;
    namespaces: Set<string>;
}

interface Scope {
    consts: Map<string, ts.Expression>;
    imports: LiteImports;
}

/** Process-wide Lite switches that add helpers to every shader-material prelude; this check doesn't model them. */
const PRELUDE_EXTENSIONS = ["enableShaderMaterialFinalColor", "enableShaderMaterialInstanceWorld"];

export function extractLiteShaders(code: string): { shaders: ExtractedShader[]; skipped: SkippedShader[] } {
    const sf = ts.createSourceFile("snippet.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const scope: Scope = { consts: collectConsts(sf), imports: collectLiteImports(sf) };
    const shaders: ExtractedShader[] = [];
    const skipped: SkippedShader[] = [];
    const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const formats = collectAttributeFormats(sf, scope);
    const extension = PRELUDE_EXTENSIONS.find((name) => new RegExp(`\\b${name}\\b`).test(code));

    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const name = liteName(node.expression, scope.imports);
            const spec = name ? CALLS[name] : undefined;
            if (name && spec) {
                const line = lineOf(node);
                const arg = node.arguments[spec.arg];
                const options = arg ? unwrap(arg) : undefined;
                const target = assignedName(node);
                const attributeFormats = target ? formats.get(target) : undefined;
                if (!options || !ts.isObjectLiteralExpression(options)) skipped.push({ call: name, line, reason: "its options are not an object literal" });
                else if (spec.kind === "shader-material" && extension) skipped.push({ call: name, line, reason: `${extension}() adds prelude helpers this check doesn't model` });
                else if (attributeFormats === UNKNOWN) skipped.push({ call: name, line, reason: "its setShaderAttributeFormats argument is not a static object" });
                else {
                    const result = readOptions(options, spec, scope, sf);
                    if ("reason" in result) skipped.push({ call: name, line, reason: result.reason });
                    else {
                        if (attributeFormats) result.input.attributeFormats = attributeFormats;
                        shaders.push({ call: name, kind: spec.kind, line, input: result.input as never, locations: result.locations });
                    }
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return { shaders, skipped };
}

/** The variable a call's result is assigned to (`const material = createShaderMaterial(...)`). */
function assignedName(call: ts.CallExpression): string | undefined {
    let node: ts.Node = call;
    while (ts.isParenthesizedExpression(node.parent) || ts.isAsExpression(node.parent) || ts.isSatisfiesExpression(node.parent)) node = node.parent;
    const parent = node.parent;
    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(parent.left)) return parent.left.text;
    return undefined;
}

/** `setShaderAttributeFormats(material, { ... })` calls, by material variable name. */
function collectAttributeFormats(sf: ts.SourceFile, scope: Scope): Map<string, Record<string, string> | typeof UNKNOWN> {
    const found = new Map<string, Record<string, string> | typeof UNKNOWN>();
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && liteName(node.expression, scope.imports) === "setShaderAttributeFormats") {
            const [target, formats] = node.arguments;
            if (target && ts.isIdentifier(unwrap(target))) {
                const value = formats ? evaluate(formats, scope, new Set()) : UNKNOWN;
                const ok = value !== UNKNOWN && typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((v) => typeof v === "string");
                found.set((unwrap(target) as ts.Identifier).text, ok ? (value as Record<string, string>) : UNKNOWN);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return found;
}

function collectLiteImports(sf: ts.SourceFile): LiteImports {
    const imports: LiteImports = { named: new Map(), namespaces: new Set() };
    for (const statement of sf.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== "@babylonjs/lite") continue;
        const bindings = statement.importClause?.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) imports.namespaces.add(bindings.name.text);
        else if (bindings) for (const el of bindings.elements) imports.named.set(el.name.text, (el.propertyName ?? el.name).text);
    }
    return imports;
}

/**
 * The Lite export a callee refers to: through `import { x as y }` or a namespace import, or by its own name
 * when it isn't imported (code fragments).
 */
function liteName(expr: ts.Expression, imports: LiteImports): string | undefined {
    expr = unwrap(expr);
    if (ts.isIdentifier(expr)) return imports.named.get(expr.text) ?? expr.text;
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
    return undefined;
}

function unwrap(expr: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr) || ts.isTypeAssertionExpression(expr) || ts.isNonNullExpression(expr)) expr = expr.expression;
    return expr;
}

/** `const` declarations by name; names declared more than once are ambiguous and dropped. */
function collectConsts(sf: ts.SourceFile): Map<string, ts.Expression> {
    const found = new Map<string, ts.Expression | null>();
    const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclarationList(node)) {
            const isConst = (node.flags & ts.NodeFlags.Const) !== 0;
            for (const decl of node.declarations) {
                if (!ts.isIdentifier(decl.name)) continue;
                const name = decl.name.text;
                found.set(name, found.has(name) || !isConst || !decl.initializer ? null : decl.initializer);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return new Map([...found].filter((e): e is [string, ts.Expression] => e[1] !== null));
}

interface ReadResult {
    input: Record<string, Value>;
    locations: Record<string, WgslLocation>;
}

function readOptions(obj: ts.ObjectLiteralExpression, spec: (typeof CALLS)[string], scope: Scope, sf: ts.SourceFile): ReadResult | { reason: string } {
    const props = new Map<string, ts.Expression>();
    for (const prop of obj.properties) {
        if (ts.isSpreadAssignment(prop)) return { reason: "its options use a spread (`...`)" };
        if (ts.isShorthandPropertyAssignment(prop)) props.set(prop.name.text, prop.name);
        else if (ts.isPropertyAssignment(prop)) {
            const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : undefined;
            if (key) props.set(key, prop.initializer);
        }
    }
    if (props.has("externalTextures")) return { reason: "external textures are bound at runtime" };
    const input: Record<string, Value> = {};
    const locations: Record<string, WgslLocation> = {};
    for (const key of spec.needed) {
        const expr = props.get(key);
        if (!expr) {
            if (spec.required.includes(key)) return { reason: `\`${key}\` is missing` };
            continue;
        }
        if (spec.wgsl.includes(key)) {
            const literal = resolveStringLiteral(expr, scope, new Set());
            if (!literal) return { reason: `\`${key}\` is not a string literal without \${} interpolation` };
            input[key] = literal.text;
            const pos = sf.getLineAndCharacterOfPosition(literal.node.getStart(sf) + 1);
            locations[key] = { line: pos.line + 1, column: pos.character + 1, exact: literal.exact };
            continue;
        }
        const value = evaluate(expr, scope, new Set());
        if (value === UNKNOWN) return { reason: `\`${key}\` is not a static value` };
        input[key] = value;
    }
    return { input, locations };
}

/** The string or template literal (and its text) that an expression resolves to. */
function resolveStringLiteral(expr: ts.Expression, scope: Scope, seen: Set<string>): { node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral; text: string; exact: boolean } | undefined {
    expr = unwrap(expr);
    if (ts.isIdentifier(expr)) {
        const init = scope.consts.get(expr.text);
        if (!init || seen.has(expr.text)) return undefined;
        seen.add(expr.text);
        return resolveStringLiteral(init, scope, seen);
    }
    if (ts.isTaggedTemplateExpression(expr) && liteName(expr.tag, scope.imports) === "wgsl") expr = expr.template;
    if (ts.isNoSubstitutionTemplateLiteral(expr)) return { node: expr, text: expr.text, exact: expr.rawText === undefined || expr.rawText === expr.text };
    if (ts.isStringLiteral(expr)) return { node: expr, text: expr.text, exact: expr.getText().slice(1, -1) === expr.text };
    return undefined;
}

/**
 * Statically evaluate literals, arrays, objects and same-file consts. Calls to Lite's compute binding helpers
 * become `{ helper, name, options }`, which the validator turns back into real declarations.
 */
function evaluate(expr: ts.Expression, scope: Scope, seen: Set<string>): Value {
    expr = unwrap(expr);
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
    if (ts.isNumericLiteral(expr)) return Number(expr.text);
    if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(expr.operand)) return -Number(expr.operand.text);
    if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (expr.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isIdentifier(expr)) {
        const init = scope.consts.get(expr.text);
        if (!init || seen.has(expr.text)) return UNKNOWN;
        return evaluate(init, scope, new Set(seen).add(expr.text));
    }
    if (ts.isCallExpression(expr)) {
        const helper = liteName(expr.expression, scope.imports);
        if (!helper || !/^compute\w*Binding$/.test(helper) || expr.arguments.length !== 2) return UNKNOWN;
        const name = evaluate(expr.arguments[0]!, scope, seen);
        const options = evaluate(expr.arguments[1]!, scope, seen);
        if (typeof name !== "string" || options === UNKNOWN || typeof options !== "object" || options === null || Array.isArray(options)) return UNKNOWN;
        return { helper, name, options };
    }
    if (ts.isArrayLiteralExpression(expr)) {
        const items: Value[] = [];
        for (const el of expr.elements) {
            const v = ts.isSpreadElement(el) ? UNKNOWN : evaluate(el, scope, seen);
            if (v === UNKNOWN) return UNKNOWN;
            items.push(v);
        }
        return items;
    }
    if (ts.isObjectLiteralExpression(expr)) {
        const out: { [key: string]: Value } = {};
        for (const prop of expr.properties) {
            let key: string | undefined;
            let v: Value = UNKNOWN;
            if (ts.isPropertyAssignment(prop) && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))) {
                key = prop.name.text;
                v = evaluate(prop.initializer, scope, seen);
            } else if (ts.isShorthandPropertyAssignment(prop)) {
                key = prop.name.text;
                v = evaluate(prop.name, scope, seen);
            }
            if (key === undefined || v === UNKNOWN) return UNKNOWN;
            out[key] = v;
        }
        return out;
    }
    return UNKNOWN;
}
