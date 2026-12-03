// A flow graph built in code (no network assets). The graph spins a box using its own
// "speed" variable, listens for a "setSpeed" custom event from the page, and announces
// "graphReady" back to the page when it starts.
import {
    addFlowGraph,
    addToScene,
    attachControl,
    buildFgGraph,
    createArcRotateCamera,
    createBox,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    dispatchFlowGraphEvent,
    FgBlockType,
    FgEventType,
    FgType,
    flowGraphBus,
    registerScene,
    startEngine,
    subscribeFgEvent,
    type FgAccessor,
} from "@babylonjs/lite";

const SPIN = "/app/spinner/rotationY";

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 3, 6, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1.2));

    const box = createBox(engine, { size: 1.6 });
    box.material = createPbrMaterial({ baseColorFactor: [0.2, 0.55, 0.95, 1], metallicFactor: 0.1, roughnessFactor: 0.45 });
    addToScene(scene, box);

    // Graphs never see the scene. They read and write through accessors keyed by pointer strings.
    const spin: FgAccessor = {
        type: FgType.Number,
        get: () => box.rotation.y,
        set: (value) => {
            box.rotation.y = value as number;
        },
    };

    const graph = await buildFgGraph(
        [
            // Every frame: rotationY += deltaTime (seconds) * speed.
            { id: "tick", type: FgBlockType.SceneTick, signalTargets: { out: [{ blockId: "spin", socket: "in" }] } },
            { id: "current", type: FgBlockType.GetProperty, config: { accessor: SPIN, type: FgType.Number } },
            { id: "speed", type: FgBlockType.GetVariable, config: { variable: "speed" } },
            {
                id: "step",
                type: FgBlockType.Multiply,
                dataSources: { a: { blockId: "tick", socket: "deltaTime" }, b: { blockId: "speed", socket: "value" } },
            },
            {
                id: "next",
                type: FgBlockType.Add,
                dataSources: { a: { blockId: "current", socket: "value" }, b: { blockId: "step", socket: "value" } },
            },
            {
                id: "spin",
                type: FgBlockType.SetProperty,
                config: { accessor: SPIN, type: FgType.Number },
                dataSources: { value: { blockId: "next", socket: "value" } },
            },

            // Page -> graph: a "setSpeed" event stores its payload in the "speed" variable.
            {
                id: "onSetSpeed",
                type: FgBlockType.ReceiveCustomEvent,
                config: { eventId: "setSpeed", valueNames: ["speed"], valueTypes: [FgType.Number] },
                signalTargets: { out: [{ blockId: "storeSpeed", socket: "in" }] },
            },
            {
                id: "storeSpeed",
                type: FgBlockType.SetVariable,
                config: { variable: "speed" },
                dataSources: { value: { blockId: "onSetSpeed", socket: "speed" } },
            },

            // Graph -> page: announce readiness once the graph has started.
            { id: "start", type: FgBlockType.SceneStart, signalTargets: { out: [{ blockId: "ready", socket: "in" }] } },
            { id: "ready", type: FgBlockType.SendCustomEvent, config: { eventId: "graphReady" } },
        ],
        { variables: { speed: { type: FgType.Number, value: 1 } } }
    );

    await addFlowGraph(scene, graph, { accessors: { [SPIN]: spin } });

    // Subscribe after addFlowGraph: the scene bus is shared by every graph on this scene.
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("#controls button"));
    subscribeFgEvent(flowGraphBus(scene), FgEventType.CustomEvent, (payload) => {
        if (payload.eventName === "graphReady") {
            buttons.forEach((button) => (button.disabled = false));
        }
    });
    for (const button of buttons) {
        button.addEventListener("click", () => dispatchFlowGraphEvent(scene, "setSpeed", { speed: Number(button.dataset.speed) }));
    }

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);
