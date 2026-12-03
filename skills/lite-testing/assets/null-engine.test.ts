import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    createNullEngine,
    createSceneContext,
    createTransformNode,
    disposeScene,
    onBeforeRender,
    stepScene,
    type EngineContext,
    type SceneContext,
} from "@babylonjs/lite";

describe("Babylon Lite scene logic", () => {
    let engine: EngineContext;
    let scene: SceneContext;

    beforeEach(() => {
        engine = createNullEngine();
        scene = createSceneContext(engine, { defaultRenderTask: false });
    });

    afterEach(() => {
        disposeScene(scene);
    });

    it("advances transforms by deterministic deltas", () => {
        const actor = createTransformNode("actor");
        onBeforeRender(scene, (deltaMs) => {
            actor.position.x += deltaMs * 0.002;
        });

        for (let frame = 0; frame < 30; frame++) {
            stepScene(engine, scene, 1000 / 60);
        }

        expect(actor.position.x).toBeCloseTo(1, 10);
    });

    it("uses the scene fixed delta when configured", () => {
        const observed: number[] = [];
        scene.fixedDeltaMs = 20;
        onBeforeRender(scene, (deltaMs) => observed.push(deltaMs));

        stepScene(engine, scene, 1);
        stepScene(engine, scene, 250);

        expect(observed).toEqual([20, 20]);
    });
});
