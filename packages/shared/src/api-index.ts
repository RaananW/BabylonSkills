import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";

export type ApiKind = "function" | "interface" | "type" | "class" | "enum" | "const";

export interface ApiEntry {
    name: string;
    kind: ApiKind;
    /** One line per overload; declaration headers only for interfaces and classes. */
    signatures: string[];
    summary: string;
    deprecated: boolean;
    category: string;
}

export interface ApiIndex {
    packageName: string;
    version: string;
    entries: ApiEntry[];
}

const MAX_TYPE_ALIAS = 160;
const MAX_SUMMARY = 220;

/** Build an API index for an installed package with a bundled `.d.ts` entry (e.g. `@babylonjs/lite`). */
export function buildApiIndex(packageDir: string): ApiIndex {
    const pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { name: string; version: string; types?: string; typings?: string };
    const dtsPath = join(packageDir, pkg.types ?? pkg.typings ?? "index.d.ts");
    const entries = indexDeclarations(readFileSync(dtsPath, "utf8"), dtsPath);
    assignCategories(entries, collectModuleCategories(join(packageDir, "lib")));
    entries.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    return { packageName: pkg.name, version: pkg.version, entries };
}

/** Parse exported declarations from a single bundled declaration file. */
export function indexDeclarations(source: string, fileName = "index.d.ts"): ApiEntry[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const declared = new Map<string, ts.Statement[]>();
    const exported = new Map<string, string>();

    for (const statement of sf.statements) {
        const name = declarationName(statement);
        if (name) {
            const list = declared.get(name) ?? [];
            list.push(statement);
            declared.set(name, list);
            if (hasExportModifier(statement)) exported.set(name, name);
        }
        if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
            for (const element of statement.exportClause.elements) {
                exported.set(element.name.text, (element.propertyName ?? element.name).text);
            }
        }
    }

    const entries: ApiEntry[] = [];
    for (const [publicName, localName] of exported) {
        const statements = declared.get(localName);
        if (!statements?.length) continue;
        const first = statements[0]!;
        const kind = kindOf(first);
        if (!kind) continue;
        const signatures = statements.map((s) => signatureOf(s, sf, publicName)).filter((s): s is string => !!s);
        const alias = publicName !== localName ? ` Alias of \`${localName}\`.` : "";
        entries.push({
            name: publicName,
            kind,
            signatures,
            summary: (summaryOf(first) + alias).trim(),
            deprecated: statements.every((s) => ts.getJSDocDeprecatedTag(s) !== undefined),
            category: "",
        });
    }
    return entries;
}

/**
 * Names a single declaration file exports: `export` declarations, `export { a as b }` lists (with or
 * without `from`) and `export * as ns`. Default exports and module augmentations (`declare module "..."`) are skipped.
 */
export function exportedDeclarationNames(source: string, fileName = "module.d.ts"): string[] {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    const names: string[] = [];
    for (const statement of sf.statements) {
        if (ts.isExportDeclaration(statement)) {
            const clause = statement.exportClause;
            if (clause && ts.isNamedExports(clause)) names.push(...clause.elements.map((e) => e.name.text));
            else if (clause && ts.isNamespaceExport(clause)) names.push(clause.name.text);
            continue;
        }
        if (!hasExportModifier(statement)) continue;
        // `export default class Foo` can't be imported as `{ Foo }`.
        if (ts.getModifiers(statement as ts.HasModifiers)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) continue;
        if (ts.isVariableStatement(statement)) {
            for (const decl of statement.declarationList.declarations) if (ts.isIdentifier(decl.name)) names.push(decl.name.text);
        } else if (ts.isModuleDeclaration(statement)) {
            if (ts.isIdentifier(statement.name)) names.push(statement.name.text);
        } else {
            const name = declarationName(statement);
            if (name) names.push(name);
        }
    }
    return names;
}

/** Every name exported by any `.d.ts` file of an installed package that is consumed through deep imports, such as `@babylonjs/core`. */
export function collectPackageExportNames(packageDir: string): Set<string> {
    const names = new Set<string>();
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) {
                if (entry.name !== "node_modules") walk(full);
            } else if (entry.name.endsWith(".d.ts")) {
                for (const name of exportedDeclarationNames(readFileSync(full, "utf8"), full)) names.add(name);
            }
        }
    };
    walk(packageDir);
    return names;
}

function declarationName(node: ts.Statement): string | undefined {
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) {
        return node.name?.text;
    }
    if (ts.isVariableStatement(node)) {
        const decl = node.declarationList.declarations[0];
        return decl && ts.isIdentifier(decl.name) ? decl.name.text : undefined;
    }
    return undefined;
}

function hasExportModifier(node: ts.Statement): boolean {
    return ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function kindOf(node: ts.Statement): ApiKind | undefined {
    if (ts.isFunctionDeclaration(node)) return "function";
    if (ts.isInterfaceDeclaration(node)) return "interface";
    if (ts.isTypeAliasDeclaration(node)) return "type";
    if (ts.isClassDeclaration(node)) return "class";
    if (ts.isEnumDeclaration(node)) return "enum";
    if (ts.isVariableStatement(node)) return "const";
    return undefined;
}

const collapse = (text: string): string => text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();

function typeParams(node: { typeParameters?: ts.NodeArray<ts.TypeParameterDeclaration> }, sf: ts.SourceFile): string {
    return node.typeParameters?.length ? `<${node.typeParameters.map((p) => p.getText(sf)).join(", ")}>` : "";
}

function heritage(node: ts.InterfaceDeclaration | ts.ClassDeclaration, sf: ts.SourceFile): string {
    return node.heritageClauses?.length ? " " + node.heritageClauses.map((h) => h.getText(sf)).join(" ") : "";
}

function signatureOf(node: ts.Statement, sf: ts.SourceFile, name: string): string | undefined {
    if (ts.isFunctionDeclaration(node)) {
        const params = node.parameters.map((p) => p.getText(sf)).join(", ");
        const ret = node.type ? `: ${node.type.getText(sf)}` : "";
        return collapse(`${name}${typeParams(node, sf)}(${params})${ret}`);
    }
    if (ts.isInterfaceDeclaration(node)) return collapse(`interface ${name}${typeParams(node, sf)}${heritage(node, sf)}`);
    if (ts.isClassDeclaration(node)) return collapse(`class ${name}${typeParams(node, sf)}${heritage(node, sf)}`);
    if (ts.isTypeAliasDeclaration(node)) {
        const full = collapse(`type ${name}${typeParams(node, sf)} = ${node.type.getText(sf)}`);
        return full.length <= MAX_TYPE_ALIAS ? full : `${full.slice(0, MAX_TYPE_ALIAS - 1)}…`;
    }
    if (ts.isEnumDeclaration(node)) {
        const members = node.members.map((m) => m.name.getText(sf));
        const shown = members.slice(0, 12).join(", ") + (members.length > 12 ? ", …" : "");
        return `enum ${name} { ${shown} }`;
    }
    if (ts.isVariableStatement(node)) {
        const decl = node.declarationList.declarations[0]!;
        return collapse(`const ${name}${decl.type ? `: ${decl.type.getText(sf)}` : ""}`);
    }
    return undefined;
}

function summaryOf(node: ts.Statement): string {
    const docs = (node as unknown as { jsDoc?: ts.JSDoc[] }).jsDoc;
    const comment = docs?.length ? ts.getTextOfJSDocComment(docs[docs.length - 1]!.comment) : undefined;
    if (!comment) return "";
    const firstParagraph = collapse(comment.split(/\n\s*\n/)[0]!).replace(/\{@link(?:code|plain)?\s+([^}|\s]+)(?:[|\s][^}]*)?\}/g, "`$1`");
    // End at a sentence boundary: punctuation followed by a capitalised word, so "e.g. while" stays intact.
    const sentence = /^(.+?[.!?])(?=\s+[A-Z`(*]|$)/.exec(firstParagraph)?.[1] ?? firstParagraph;
    return sentence.length <= MAX_SUMMARY ? sentence : `${sentence.slice(0, MAX_SUMMARY - 1)}…`;
}

/** Map runtime export names to the top-level `lib/` folder that declares them. */
export function collectModuleCategories(libDir: string): Map<string, string> {
    const categories = new Map<string, string>();
    if (!existsSync(libDir)) return categories;
    const files: string[] = [];
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) {
                if (entry.name !== "_chunks") walk(full);
            } else if (entry.name.endsWith(".js")) files.push(full);
        }
    };
    walk(libDir);
    files.sort();
    for (const file of files) {
        const rel = relative(libDir, file).split(sep);
        if (rel.length === 1 && rel[0] === "index.js") continue;
        const category = rel.length > 1 ? rel[0]! : "core";
        const text = readFileSync(file, "utf8");
        for (const match of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
            for (const part of match[1]!.split(",")) {
                const [local, , alias] = part.trim().split(/\s+/);
                if (!local) continue;
                const exportedName = alias ?? local;
                // A re-export only fills a gap; the declaring module always wins.
                if (!categories.has(exportedName) || declares(text, local)) categories.set(exportedName, category);
            }
        }
    }
    return categories;
}

function declares(text: string, name: string): boolean {
    const escaped = name.replace(/[$]/g, "\\$");
    return new RegExp(`(?:^|\\n)\\s*(?:async\\s+)?(?:function\\*?|class|const|let|var)\\s+${escaped}\\b`).test(text);
}

/** Runtime exports use their module folder; types take the most common category of functions that mention them. */
export function assignCategories(entries: ApiEntry[], moduleCategories: Map<string, string>): void {
    for (const entry of entries) entry.category = moduleCategories.get(entry.name) ?? "";
    const runtime = entries.filter((e) => e.category);
    for (const entry of entries) {
        if (entry.category) continue;
        const word = new RegExp(`\\b${entry.name.replace(/[$]/g, "\\$")}\\b`);
        const tally = new Map<string, number>();
        for (const fn of runtime) {
            if (fn.signatures.some((s) => word.test(s))) tally.set(fn.category, (tally.get(fn.category) ?? 0) + 1);
        }
        const best = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
        entry.category = best?.[0] ?? "types";
    }
}

const KIND_ORDER: ApiKind[] = ["function", "const", "class", "enum", "interface", "type"];
const KIND_TITLES: Record<ApiKind, string> = {
    function: "Functions",
    const: "Constants",
    class: "Classes",
    enum: "Enums",
    interface: "Interfaces",
    type: "Types",
};

/** Render one Markdown file per category plus an `index.md`. Keys are file names. */
export function renderApiIndexMarkdown(index: ApiIndex): Map<string, string> {
    const files = new Map<string, string>();
    const header = (title: string): string =>
        `# ${title}\n\n<!-- Generated from ${index.packageName}@${index.version} by tools/gen-api-index.ts. Do not edit. -->\n\n`;
    const byCategory = new Map<string, ApiEntry[]>();
    for (const entry of index.entries) byCategory.set(entry.category, [...(byCategory.get(entry.category) ?? []), entry]);
    const categories = [...byCategory.keys()].sort();

    let toc = header(`${index.packageName} ${index.version} API index`);
    toc += `${index.entries.length} public exports, grouped by the module folder that defines them. Types are grouped with the functions that use them.\n\n`;
    toc += "| Category | Exports | Examples |\n|---|---|---|\n";
    for (const category of categories) {
        const list = byCategory.get(category)!;
        const examples = list.filter((e) => e.kind === "function").slice(0, 4).map((e) => `\`${e.name}\``).join(", ");
        toc += `| [${category}](${category}.md) | ${list.length} | ${examples} |\n`;
    }
    files.set("index.md", toc);

    for (const category of categories) {
        const list = byCategory.get(category)!;
        let md = header(`${index.packageName} API: ${category}`);
        for (const kind of KIND_ORDER) {
            const ofKind = list.filter((e) => e.kind === kind);
            if (!ofKind.length) continue;
            md += `## ${KIND_TITLES[kind]}\n\n`;
            for (const entry of ofKind) {
                const note = (entry.deprecated ? "**Deprecated.** " : "") + entry.summary;
                const [first, ...overloads] = entry.signatures;
                md += `- \`${escapeTicks(first ?? entry.name)}\`${note ? ` — ${note}` : ""}\n`;
                for (const overload of overloads) md += `  - \`${escapeTicks(overload)}\`\n`;
            }
            md += "\n";
        }
        files.set(`${category}.md`, md);
    }
    return files;
}

function escapeTicks(text: string): string {
    return text.replace(/`/g, "'");
}
