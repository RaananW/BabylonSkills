import {
    createNullEngine,
    createSceneContext,
    disposeScene,
    onBeforeRender,
    runHeadlessSteps,
} from "@babylonjs/lite";

export interface SimulationResult {
    steps: number;
    elapsedMs: number;
    position: number;
}

/** Runs deterministic scene update logic without a canvas or GPU. */
export function simulate(steps: number, deltaMs = 1000 / 60): SimulationResult {
    const engine = createNullEngine();
    const scene = createSceneContext(engine, { defaultRenderTask: false });
    let elapsedMs = 0;
    let position = 0;

    onBeforeRender(scene, (frameDeltaMs) => {
        elapsedMs += frameDeltaMs;
        position += frameDeltaMs * 0.001 * 2;
    });

    runHeadlessSteps(engine, scene, steps, deltaMs);
    disposeScene(scene);
    return { steps, elapsedMs, position };
}

async function main(): Promise<void> {
    const result = simulate(120);
    console.log(result);
}

main().catch(console.error);
