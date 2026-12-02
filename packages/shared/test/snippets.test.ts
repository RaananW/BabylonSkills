import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectCheckUnits, typecheckUnits } from "../src/snippets.ts";
import { loadSkills } from "../src/skills.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

describe("snippet type-check against the installed engines", () => {
    it("passes real Lite code and rejects invented Lite APIs at the SKILL.md line", () => {
        // Fixtures live under the repo so module resolution finds the pinned engine packages.
        const base = join(repoRoot, ".cache", "test-fixtures");
        mkdirSync(base, { recursive: true });
        const root = mkdtempSync(join(base, "skills-"));
        mkdirSync(join(root, "lite-demo"));
        writeFileSync(
            join(root, "lite-demo", "SKILL.md"),
            [
                "---",
                "name: lite-demo",
                "description: Demo. Use when testing.",
                "metadata:",
                "  engine: lite",
                "---",
                "```ts",
                'import { createEngine, createSceneContext } from "@babylonjs/lite";',
                "const engine = await createEngine(document.createElement(\"canvas\"));",
                "createSceneContext(engine);",
                "```",
                "```ts",
                'import { createScene } from "@babylonjs/lite";',
                "```",
                "```ts no-check",
                "this is not code",
                "```",
            ].join("\n"),
        );
        const units = collectCheckUnits(loadSkills(root).skills);
        expect(units).toHaveLength(2);
        const diagnostics = typecheckUnits(units, join(root, ".snippets"));
        expect(diagnostics).toHaveLength(1);
        expect(diagnostics[0]).toMatchObject({ line: 13 });
        expect(diagnostics[0]!.message).toContain("createScene");
    }, 60_000);
});
