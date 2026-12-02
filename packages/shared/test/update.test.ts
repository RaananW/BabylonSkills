import { describe, expect, it } from "vitest";
import type { ApiEntry, ApiIndex } from "../src/api-index.ts";
import { changelogEntries, classifySkillUpdate, diffApiIndexes, setFrontmatterMetadata, widenRange, type SkillUpdateInput } from "../src/update.ts";

const entry = (name: string, signature: string, category = "scene"): ApiEntry => ({ name, kind: "function", signatures: [signature], summary: "", deprecated: false, category });
const index = (version: string, entries: ApiEntry[]): ApiIndex => ({ packageName: "@babylonjs/lite", version, entries });

const changelog = `# Changelog

## @babylonjs/lite v1.45.0

### ⚠️ BREAKING CHANGES

- **scene:** make overlays opt-in ([#1](https://x))

### 🐛 Bug Fixes

- **mesh:** fix \`createSphere\` normals ([#2](https://x))

## @babylonjs/lite v1.44.0

### ✨ Features

- add things ([#3](https://x))

## @babylonjs/lite v1.43.0

### ✨ Features

- **shadow:** older entry ([#4](https://x))
`;

describe("engine update", () => {
    it("diffs API indexes into added, removed and changed signatures", () => {
        const diff = diffApiIndexes(index("1.0.0", [entry("a", "a(): void"), entry("b", "b(): void"), entry("c", "c(): void")]), index("1.1.0", [entry("a", "a(x: number): void"), entry("c", "c(): void"), entry("d", "d(): void")]));
        expect(diff.added.map((e) => e.name)).toEqual(["d"]);
        expect(diff.removed.map((e) => e.name)).toEqual(["b"]);
        expect(diff.changed).toEqual([{ name: "a", before: ["a(): void"], after: ["a(x: number): void"] }]);
    });

    it("reads changelog entries in the (from, to] window with scope and breaking flag", () => {
        const entries = changelogEntries(changelog, "1.43.0", "1.45.0");
        expect(entries.map((e) => [e.version, e.scope, e.breaking])).toEqual([
            ["1.45.0", "scene", true],
            ["1.45.0", "mesh", false],
            ["1.44.0", undefined, false],
        ]);
    });

    it("widens ranges keeping the lower bound and upper-bound granularity", () => {
        expect(widenRange(">=1.43.0 <1.44.0", "1.45.2")).toBe(">=1.43.0 <1.46.0");
        expect(widenRange(">=9.0.0 <10.0.0", "10.1.0")).toBe(">=9.0.0 <11.0.0");
        expect(widenRange(">=9.0.0 <10.0.0", "9.5.0")).toBe(">=9.0.0 <10.0.0");
    });

    describe("classifySkillUpdate", () => {
        const base: SkillUpdateInput = {
            name: "lite-x",
            ranges: { "babylon-lite": ">=1.43.0 <1.44.0", babylonjs: ">=9.0.0 <10.0.0" },
            newVersions: { "babylon-lite": "1.45.0", babylonjs: "9.40.0" },
            diagnostics: [],
            liteSymbols: new Set(["createEngine"]),
            liteDiff: { added: [], removed: [], changed: [] },
            liteChangelog: changelogEntries(changelog, "1.43.0", "1.45.0"),
            liteCategories: new Map([["createEngine", "engine"], ["createSphere", "mesh"], ["addToScene", "scene"]]),
        };

        it("auto-verifies when nothing the skill uses changed", () => {
            expect(classifySkillUpdate(base)).toMatchObject({ status: "auto-verified", reasons: [], newRanges: { "babylon-lite": ">=1.43.0 <1.46.0", babylonjs: ">=9.0.0 <10.0.0" } });
        });

        it("leaves skills alone when the new versions are already in range", () => {
            expect(classifySkillUpdate({ ...base, newVersions: { "babylon-lite": "1.43.5", babylonjs: "9.40.0" } }).status).toBe("in-range");
        });

        it("still flags an in-range skill that uses a removed symbol", () => {
            const result = classifySkillUpdate({
                ...base,
                ranges: { "babylon-lite": ">=1.0.0 <2.0.0" },
                liteDiff: { added: [], removed: [entry("createEngine", "createEngine(): void")], changed: [] },
            });
            expect(result).toMatchObject({ status: "needs-review", reasons: ["Uses `createEngine`, which was removed."], newRanges: { "babylon-lite": ">=1.0.0 <2.0.0" } });
        });

        it("flags type errors, removed or changed symbols, changelog mentions and breaking scopes", () => {
            const result = classifySkillUpdate({
                ...base,
                diagnostics: ["SKILL.md:20 bad"],
                liteSymbols: new Set(["createEngine", "createSphere", "addToScene", "oldThing", "Mesh"]),
                liteDiff: { added: [], removed: [entry("oldThing", "oldThing(): void")], changed: [{ name: "Mesh", before: ["interface Mesh"], after: ["interface Mesh extends Node"] }] },
            });
            expect(result.status).toBe("needs-review");
            expect(result.reasons).toEqual([
                "Type error: SKILL.md:20 bad",
                "Uses `oldThing`, which was removed.",
                "Uses `Mesh`, whose signature changed.",
                "Breaking change 1.45.0 in `scene`, which this skill uses: make overlays opt-in ([#1](https://x))",
                "Changelog 1.45.0 mentions `createSphere`: fix `createSphere` normals ([#2](https://x))",
            ]);
        });

        it("moves pinned ranges to the new minor and skips content heuristics", () => {
            const result = classifySkillUpdate({ ...base, rangePolicy: "pinned", liteSymbols: new Set(["addToScene"]) });
            expect(result).toMatchObject({ status: "auto-verified", newRanges: { "babylon-lite": ">=1.45.0 <1.46.0" } });
        });
    });

    it("rewrites one frontmatter metadata value without touching the body", () => {
        const raw = '---\nname: x\nmetadata:\n  babylon-lite: ">=1.0.0 <1.1.0"\n---\nbabylon-lite: body text\n';
        expect(setFrontmatterMetadata(raw, "babylon-lite", ">=1.0.0 <1.3.0")).toBe('---\nname: x\nmetadata:\n  babylon-lite: ">=1.0.0 <1.3.0"\n---\nbabylon-lite: body text\n');
        expect(() => setFrontmatterMetadata(raw, "babylonjs", "x")).toThrow();
    });
});
