import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.ts";
import { bundleRoot } from "../src/context.ts";

let client: Client;

beforeAll(async () => {
    // A directory with no node_modules of its own exercises the walk-up resolution path.
    const project = join(bundleRoot, ".cache", "mcp-test-project");
    mkdirSync(project, { recursive: true });
    const server = createServer(project);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterAll(async () => {
    await client.close();
});

const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const result = await client.callTool({ name, arguments: args });
    return (result.content as { text: string }[])[0]!.text;
};

describe("babylon-skills MCP server", () => {
    it("finds Lite functions by topic", async () => {
        const out = await call("search_babylon_lite_api", { query: "directional shadow generator", limit: 5 });
        expect(out).toMatch(/createPcfDirectionalShadowGenerator|createCsmDirectionalShadowGenerator/);
    });

    it("returns full declarations and suggests real names for invented ones", async () => {
        const out = await call("get_babylon_lite_api", { names: ["EngineOptions", "createScene"] });
        expect(out).toContain("useHighPrecisionMatrix");
        expect(out).toMatch(/createScene\n\nNot an export[\s\S]*createSceneContext/);
    });

    it("validates code: passes real Lite code, rejects invented APIs and Babylon.js idioms", async () => {
        const good = 'import { createEngine, createSceneContext } from "@babylonjs/lite";\nasync function main() { createSceneContext(await createEngine(document.createElement("canvas"))); }\nmain();';
        expect(await call("validate_babylon_code", { code: good })).toMatch(/^OK/);
        const bad = 'import { createScene } from "@babylonjs/lite";\nengine.runRenderLoop(() => scene.render());';
        const out = await call("validate_babylon_code", { code: bad });
        expect(out).toContain("runRenderLoop");
        expect(out).toMatch(/createScene/);
    }, 60_000);

    it("recommends Babylon.js when WebGL is required and Lite when features exist", async () => {
        expect(await call("recommend_babylon_engine", { features: ["glTF loading"], needsWebGL: true })).toMatch(/^Use Babylon\.js/);
        expect(await call("recommend_babylon_engine", { features: ["glTF loading", "WebXR"] })).toMatch(/^Use Babylon Lite/);
    });

    it("exposes skills as resources", async () => {
        const { resources } = await client.listResources();
        expect(resources.map((r) => r.name)).toContain("babylon-core-rules");
        const read = await client.readResource({ uri: "babylon-skill://babylon-core-rules" });
        expect((read.contents[0] as { text: string }).text).toContain("# Babylon core rules");
    });
});
