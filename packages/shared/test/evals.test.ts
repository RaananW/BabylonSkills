import { describe, expect, it } from "vitest";
import { gradeAnswer, parseEvalFile } from "../src/evals.ts";

const noErrors = () => [];
const answer = (code: string) => `Here you go:\n\n\`\`\`ts\n${code}\n\`\`\`\n`;

describe("eval grading", () => {
    it("passes a Lite answer that compiles and uses the expected APIs", () => {
        const grade = gradeAnswer(answer('import { createEngine, createBox } from "@babylonjs/lite";\ncreateBox;\ncreateEngine;'), { engine: "lite", uses: ["createEngine"], usesAny: [["createBox", "createSphere"]], avoids: ["createDefaultCamera"] }, noErrors);
        expect(grade).toMatchObject({ pass: true, score: 1 });
    });

    it("accepts Underglass packages for Lite eval cases", () => {
        const grade = gradeAnswer(
            answer('import { createCanvasHosts, mountApplicationModule } from "@underglass/core";\ncreateCanvasHosts;\nmountApplicationModule;'),
            { engine: "lite", uses: ["createCanvasHosts", "mountApplicationModule"] },
            noErrors,
        );
        expect(grade).toMatchObject({ pass: true, score: 1 });
    });

    it("fails wrong engine, forbidden idioms, type errors and missing APIs", () => {
        const grade = gradeAnswer(
            answer('import { Scene } from "@babylonjs/core/scene";\nconst s = new Scene(engine);'),
            { engine: "lite", uses: ["createEngine"] },
            () => [{ source: "answer", line: 1, column: 1, message: "Cannot find name 'engine'." }],
        );
        expect(grade.checks.filter((c) => !c.pass).map((c) => c.name)).toEqual(["engine", "no-forbidden-apis", "compiles", "uses-expected-apis"]);
    });

    it("ignores code blocks that don't import a Babylon package", () => {
        const grade = gradeAnswer("```bash\nnpm i @babylonjs/lite\n```", { engine: "lite" }, noErrors);
        expect(grade.checks.find((c) => c.name === "has-code")!.pass).toBe(false);
    });

    it("rejects malformed eval files with every problem listed", () => {
        expect(() => parseEvalFile("skill: x\ncases:\n  - id: Bad Id\n    prompt: short\n    expect: { engine: webgl, extra: 1 }\n")).toThrow(/id must be kebab-case[\s\S]*prompt must be[\s\S]*engine must be/);
    });
});
