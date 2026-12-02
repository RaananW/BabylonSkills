import { parse as parseYaml } from "yaml";

export class SkillParseError extends Error {
    constructor(
        message: string,
        readonly line?: number,
    ) {
        super(message);
        this.name = "SkillParseError";
    }
}

export interface ParsedSkillFile {
    frontmatter: Record<string, unknown>;
    body: string;
    /** 1-based line number in the original file where `body` starts. */
    bodyStartLine: number;
}

/** Split a SKILL.md into YAML frontmatter and Markdown body. */
export function parseSkillFile(text: string): ParsedSkillFile {
    const normalized = text.replace(/\r\n?/g, "\n");
    const lines = normalized.split("\n");
    if (lines[0] !== "---") {
        throw new SkillParseError("SKILL.md must start with a '---' YAML frontmatter delimiter", 1);
    }
    const closing = lines.indexOf("---", 1);
    if (closing === -1) {
        throw new SkillParseError("SKILL.md frontmatter is missing its closing '---' delimiter", 1);
    }
    let frontmatter: unknown;
    try {
        frontmatter = parseYaml(lines.slice(1, closing).join("\n"));
    } catch (error) {
        throw new SkillParseError(`Invalid YAML frontmatter: ${(error as Error).message}`, 2);
    }
    if (frontmatter === null || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
        throw new SkillParseError("SKILL.md frontmatter must be a YAML mapping", 2);
    }
    return {
        frontmatter: frontmatter as Record<string, unknown>,
        body: lines.slice(closing + 1).join("\n"),
        bodyStartLine: closing + 2,
    };
}

export interface CodeBlock {
    /** Language from the fence info string, lowercased. Empty when absent. */
    lang: string;
    /** Bare words after the language, e.g. `no-check` or `foreign`. */
    flags: Set<string>;
    /** `key=value` pairs after the language, e.g. `engine=babylonjs`. */
    attrs: Record<string, string>;
    code: string;
    /** 1-based line of the first code line, relative to the text passed in. */
    line: number;
}

const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;

/** Extract fenced code blocks (CommonMark backtick and tilde fences). */
export function extractCodeBlocks(markdown: string): CodeBlock[] {
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    const blocks: CodeBlock[] = [];
    for (let i = 0; i < lines.length; i++) {
        const open = FENCE_OPEN.exec(lines[i]!);
        if (!open) continue;
        const indent = open[1]!.length;
        const fence = open[2]!;
        const info = open[3]!.trim();
        if (fence[0] === "`" && info.includes("`")) continue;
        const [lang = "", ...rest] = info.split(/\s+/).filter(Boolean);
        const flags = new Set<string>();
        const attrs: Record<string, string> = {};
        for (const token of rest) {
            const eq = token.indexOf("=");
            if (eq > 0) attrs[token.slice(0, eq)] = token.slice(eq + 1);
            else flags.add(token);
        }
        const closeRe = new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
        const code: string[] = [];
        let j = i + 1;
        for (; j < lines.length; j++) {
            if (closeRe.test(lines[j]!)) break;
            code.push(stripIndent(lines[j]!, indent));
        }
        blocks.push({ lang: lang.toLowerCase(), flags, attrs, code: code.join("\n"), line: i + 2 });
        i = j;
    }
    return blocks;
}

function stripIndent(line: string, indent: number): string {
    let n = 0;
    while (n < indent && line[n] === " ") n++;
    return line.slice(n);
}

export interface MarkdownLink {
    target: string;
    line: number;
}

/** Inline Markdown links and images outside code fences and code spans. */
export function extractLinks(markdown: string): MarkdownLink[] {
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    const links: MarkdownLink[] = [];
    let fence: string | null = null;
    lines.forEach((raw, index) => {
        const open = FENCE_OPEN.exec(raw);
        if (fence) {
            if (open && open[2]!.startsWith(fence) && open[3]!.trim() === "") fence = null;
            return;
        }
        if (open) {
            fence = open[2]!;
            return;
        }
        const line = raw.replace(/`[^`]*`/g, "");
        for (const match of line.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
            links.push({ target: match[1]!, line: index + 1 });
        }
    });
    return links;
}
