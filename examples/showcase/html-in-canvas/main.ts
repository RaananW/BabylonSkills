import {
    AcesToneMapping,
    addToScene,
    attachControl,
    createArcRotateCamera,
    createBox,
    createCylinder,
    createDirectionalLight,
    createEngine,
    createGround,
    createHemisphericLight,
    createHtmlTexture,
    createPbrMaterial,
    createPcfDirectionalShadowGenerator,
    createPlane,
    createSceneContext,
    createTorus,
    disposeEngine,
    disposeHtmlTexture,
    disposeScene,
    isHtmlInCanvasSupported,
    loadProceduralSkyEnvironment,
    onBeforeRender,
    registerSceneWithShadowSupport,
    requestHtmlTextureUpdate,
    setPbrEmissive,
    setShadowTaskCasterMeshes,
    startEngine,
    stopEngine,
    whenHtmlTextureReady,
} from "@babylonjs/lite";
import { mountExampleMeta } from "../shared/meta.js";
import { bindVisibilityPause, prefersReducedMotion, showFallback } from "../shared/webgpu.js";

type TelemetryMode = "orbital" | "thermal" | "power";
type RenderMode = "native" | "polyfill" | "fallback";

interface Metric {
    label: string;
    value: string;
    unit: string;
}

interface TelemetryPreset {
    title: string;
    chartLabel: string;
    color: string;
    points: readonly number[];
    bars: readonly number[];
    metrics: readonly [Metric, Metric, Metric];
}

const TELEMETRY: Record<TelemetryMode, TelemetryPreset> = {
    orbital: {
        title: "Orbital Solution",
        chartLabel: "Apogee / Perigee Drift",
        color: "#38bdf8",
        points: [112, 92, 100, 68, 77, 46, 55, 30, 42],
        bars: [14, 24, 19, 34, 28, 46, 39, 55],
        metrics: [
            { label: "Altitude", value: "412.8", unit: "km" },
            { label: "Velocity", value: "7.67", unit: "km/s" },
            { label: "Inclination", value: "51.6", unit: "°" },
        ],
    },
    thermal: {
        title: "Thermal Envelope",
        chartLabel: "Core Temperature Gradient",
        color: "#f59e0b",
        points: [96, 93, 88, 82, 73, 66, 59, 54, 48],
        bars: [22, 27, 33, 38, 45, 50, 57, 63],
        metrics: [
            { label: "Core", value: "712", unit: "K" },
            { label: "Coolant", value: "286", unit: "K" },
            { label: "Heat Flux", value: "84", unit: "%" },
        ],
    },
    power: {
        title: "Power Distribution",
        chartLabel: "Grid Demand / Reserve",
        color: "#a78bfa",
        points: [104, 78, 91, 62, 74, 44, 63, 35, 51],
        bars: [30, 48, 34, 57, 43, 62, 54, 71],
        metrics: [
            { label: "Reactor", value: "86", unit: "MW" },
            { label: "Bus Sync", value: "99.2", unit: "%" },
            { label: "Reserve", value: "28", unit: "MW" },
        ],
    },
};

function setRenderBadge(mode: RenderMode, badge: HTMLElement, screenBadge: Element | null): void {
    const labels: Record<RenderMode, string> = {
        native: "Native HTML-in-Canvas",
        polyfill: "Polyfill HTML-in-Canvas",
        fallback: "SVG Fallback",
    };
    const text = labels[mode];
    badge.textContent = text;
    badge.classList.toggle("ok", mode !== "fallback");
    badge.classList.toggle("warn", mode === "fallback");
    if (screenBadge) screenBadge.textContent = text;
}

async function main(): Promise<void> {
    mountExampleMeta("html-in-canvas");

    if (!("gpu" in navigator)) {
        showFallback(
            "fallback",
            "WebGPU is not available in this browser",
            "Babylon Lite renders via WebGPU. Open this showcase in a recent Chrome, Edge, or Safari with WebGPU enabled.",
        );
        return;
    }

    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const panel = document.getElementById("telemetryPanel") as HTMLElement;
    const modeBadge = document.getElementById("modeBadge") as HTMLElement;
    const alertToggle = document.getElementById("alertToggle") as HTMLButtonElement;
    const reactorSlider = document.getElementById("reactorLoad") as HTMLInputElement;
    const reactorOutput = document.getElementById("reactorOutput") as HTMLOutputElement;

    let engine: Awaited<ReturnType<typeof createEngine>>;
    try {
        engine = await createEngine(canvas, {
            msaaSamples: 4,
            maxDevicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        });
    } catch (error) {
        showFallback(
            "fallback",
            "Could not initialize WebGPU adapter",
            error instanceof Error ? error.message : String(error),
        );
        return;
    }

    const polyfillApi = await import("@underglass/html-in-canvas-polyfill");
    const nativeSupport = polyfillApi.hasNativeSupport();
    let polyfillInstalled = false;
    let renderMode: RenderMode = "native";
    if (!nativeSupport) {
        const status = polyfillApi.install();
        polyfillInstalled = status.polyfilled;
        renderMode = status.polyfilled ? "polyfill" : "fallback";
    }

    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.018, g: 0.035, b: 0.065, a: 1 };
    scene.imageProcessing = {
        exposure: 1.03,
        contrast: 1.09,
        toneMappingEnabled: true,
        toneMapping: AcesToneMapping,
    };

    const camera = createArcRotateCamera(-Math.PI / 2 + 0.28, 1.24, 6.7, { x: 0, y: 1.42, z: 0 });
    camera.fov = 0.72;
    camera.lowerRadiusLimit = 4.3;
    camera.upperRadiusLimit = 10;
    camera.lowerBetaLimit = 0.65;
    camera.upperBetaLimit = Math.PI / 2 - 0.04;
    addToScene(scene, camera);
    const detachControls = attachControl(camera, canvas, scene);

    await loadProceduralSkyEnvironment(scene, {
        sunDirection: [0.48, 0.72, -0.5],
        luminance: 0.82,
        turbidity: 4.6,
        rayleigh: 2.2,
        mieCoefficient: 0.005,
        mieDirectionalG: 0.8,
    });

    const key = createDirectionalLight([-0.48, -0.78, 0.46], 2.45);
    key.diffuse = [1, 0.93, 0.84];
    key.specular = [1, 0.95, 0.88];
    key.position.set(6, 9, -5);
    addToScene(scene, key);

    const fill = createHemisphericLight([0, 1, 0], 0.38);
    fill.diffuseColor = [0.32, 0.56, 0.82];
    fill.groundColor = [0.025, 0.035, 0.06];
    addToScene(scene, fill);

    const floor = createGround(engine, { width: 22, height: 22 });
    floor.material = createPbrMaterial({
        baseColorFactor: [0.075, 0.095, 0.13, 1],
        metallicFactor: 0.58,
        roughnessFactor: 0.3,
        environmentIntensity: 0.82,
    });
    floor.receiveShadows = true;
    addToScene(scene, floor);

    const mattePad = createCylinder(engine, { height: 0.08, diameter: 4.5, tessellation: 64 });
    mattePad.position.set(0, 0.04, 0.12);
    mattePad.material = createPbrMaterial({
        baseColorFactor: [0.055, 0.075, 0.105, 1],
        metallicFactor: 0.22,
        roughnessFactor: 0.76,
    });
    mattePad.receiveShadows = true;
    addToScene(scene, mattePad);

    const brushedMetal = createPbrMaterial({
        baseColorFactor: [0.18, 0.23, 0.3, 1],
        metallicFactor: 0.9,
        roughnessFactor: 0.28,
    });
    const darkMetal = createPbrMaterial({
        baseColorFactor: [0.035, 0.055, 0.085, 1],
        metallicFactor: 0.72,
        roughnessFactor: 0.36,
    });
    const trimMetal = createPbrMaterial({
        baseColorFactor: [0.35, 0.42, 0.5, 1],
        metallicFactor: 0.95,
        roughnessFactor: 0.2,
    });

    const base = createCylinder(engine, { height: 0.18, diameter: 2.65, tessellation: 48 });
    base.position.set(0, 0.17, 0.1);
    base.material = brushedMetal;
    base.receiveShadows = true;
    addToScene(scene, base);

    const lowerRing = createTorus(engine, { diameter: 2.56, thickness: 0.07, tessellation: 56 });
    lowerRing.position.set(0, 0.27, 0.1);
    lowerRing.material = trimMetal;
    addToScene(scene, lowerRing);

    const pedestal = createBox(engine, { width: 0.72, height: 1.14, depth: 0.5 });
    pedestal.position.set(0, 0.83, 0.15);
    pedestal.rotation.x = -0.05;
    pedestal.material = brushedMetal;
    addToScene(scene, pedestal);

    const neck = createBox(engine, { width: 1.45, height: 0.28, depth: 0.42 });
    neck.position.set(0, 1.32, 0.06);
    neck.rotation.x = 0.1;
    neck.material = darkMetal;
    addToScene(scene, neck);

    const bezel = createBox(engine, { width: 3.38, height: 2.17, depth: 0.18 });
    bezel.position.set(0, 2.08, 0);
    bezel.rotation.x = 0.13;
    bezel.material = brushedMetal;
    bezel.receiveShadows = true;
    addToScene(scene, bezel);

    const bezelInset = createBox(engine, { width: 3.14, height: 1.94, depth: 0.08 });
    bezelInset.position.set(0, 2.08, -0.105);
    bezelInset.rotation.x = 0.13;
    bezelInset.material = darkMetal;
    addToScene(scene, bezelInset);

    const leftStatusMaterial = createPbrMaterial({
        baseColorFactor: [0.05, 0.55, 0.78, 1],
        metallicFactor: 0.18,
        roughnessFactor: 0.24,
    });
    const rightStatusMaterial = createPbrMaterial({
        baseColorFactor: [0.05, 0.72, 0.48, 1],
        metallicFactor: 0.18,
        roughnessFactor: 0.24,
    });
    const leftGlow: [number, number, number] = [0.08, 0.85, 1.2];
    const rightGlow: [number, number, number] = [0.08, 1.0, 0.55];
    setPbrEmissive(leftStatusMaterial, leftGlow);
    setPbrEmissive(rightStatusMaterial, rightGlow);

    const leftStatus = createBox(engine, { width: 0.055, height: 1.76, depth: 0.055 });
    leftStatus.position.set(-1.61, 2.08, -0.145);
    leftStatus.rotation.x = 0.13;
    leftStatus.material = leftStatusMaterial;
    addToScene(scene, leftStatus);

    const rightStatus = createBox(engine, { width: 0.055, height: 1.76, depth: 0.055 });
    rightStatus.position.set(1.61, 2.08, -0.145);
    rightStatus.rotation.x = 0.13;
    rightStatus.material = rightStatusMaterial;
    addToScene(scene, rightStatus);

    const htmlTexture = createHtmlTexture(engine, panel, {
        width: 768,
        height: 480,
        autoUpdate: true,
        useSvgFallback: true,
    });

    if (!nativeSupport && !isHtmlInCanvasSupported(engine)) renderMode = "fallback";
    setRenderBadge(renderMode, modeBadge, panel.querySelector("[data-render-mode]"));

    const screenMaterial = createPbrMaterial({
        baseColorFactor: [0.11, 0.14, 0.18, 1],
        baseColorTexture: htmlTexture,
        emissiveTexture: htmlTexture,
        metallicFactor: 0.04,
        roughnessFactor: 0.24,
        environmentIntensity: 0.34,
    });
    setPbrEmissive(screenMaterial, [0.9, 0.93, 0.96]);

    const screen = createPlane(engine, { width: 3.0, height: 1.875 });
    screen.position.set(0, 2.08, -0.152);
    screen.rotation.x = 0.13;
    screen.material = screenMaterial;
    addToScene(scene, screen);

    const shadow = createPcfDirectionalShadowGenerator(engine, key, {
        mapSize: 1024,
        bias: 0.0015,
        normalBias: 0.025,
        darkness: 0.28,
        orthoMinZ: 0.5,
        orthoMaxZ: 28,
    });
    key.shadowGenerator = shadow;
    setShadowTaskCasterMeshes(shadow, [mattePad, base, lowerRing, pedestal, neck, bezel]);

    await registerSceneWithShadowSupport(scene);
    await whenHtmlTextureReady(htmlTexture);

    const modeTitle = panel.querySelector("[data-mode-title]");
    const chartLabel = panel.querySelector("[data-chart-label]");
    const sparkline = panel.querySelector("[data-sparkline]");
    const chartBars = [...panel.querySelectorAll<SVGRectElement>("[data-chart-bar]")];
    const metricLabels = [...panel.querySelectorAll("[data-metric-label]")];
    const metricValues = [...panel.querySelectorAll("[data-metric-value]")];
    const metricUnits = [...panel.querySelectorAll("[data-metric-unit]")];
    const stateLabel = panel.querySelector("[data-state]");
    const reactorReadout = panel.querySelector("[data-reactor-readout]");
    const reactorFill = panel.querySelector("[data-reactor-fill]") as HTMLElement | null;
    const modeButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-telemetry-mode]")];
    const reducedMotion = prefersReducedMotion();
    const listenerController = new AbortController();
    let telemetryMode: TelemetryMode = "orbital";
    let reactorLoad = Number(reactorSlider.value);
    let alertActive = false;

    const requestPanelRefresh = (): void => {
        if (renderMode !== "native") requestHtmlTextureUpdate(engine, htmlTexture);
    };

    const updateStatusLights = (pulse = 1): void => {
        if (alertActive) {
            leftGlow[0] = 1.35 * pulse;
            leftGlow[1] = 0.08;
            leftGlow[2] = 0.035;
            rightGlow[0] = 1.2 * pulse;
            rightGlow[1] = 0.38 * pulse;
            rightGlow[2] = 0.025;
        } else {
            leftGlow[0] = 0.08;
            leftGlow[1] = 0.85;
            leftGlow[2] = 1.2;
            rightGlow[0] = 0.08;
            rightGlow[1] = 1.0;
            rightGlow[2] = 0.55;
        }
    };

    const updateReactor = (): void => {
        const percent = Math.round((reactorLoad / 120) * 100);
        reactorOutput.value = `${reactorLoad} MW`;
        if (reactorReadout) reactorReadout.textContent = `${reactorLoad} MW · ${percent}%`;
        if (reactorFill) reactorFill.style.width = `${percent}%`;
        if (telemetryMode === "power" && metricValues[0]) metricValues[0].textContent = String(reactorLoad);
        requestPanelRefresh();
    };

    const updateTelemetryMode = (mode: TelemetryMode): void => {
        telemetryMode = mode;
        const preset = TELEMETRY[mode];
        if (modeTitle) modeTitle.textContent = preset.title;
        if (chartLabel) chartLabel.textContent = preset.chartLabel;
        if (sparkline) {
            const points = preset.points.map((value, index) => `${index * 45},${value}`).join(" ");
            sparkline.setAttribute("points", points);
            sparkline.setAttribute("stroke", preset.color);
        }
        chartBars.forEach((bar, index) => {
            const height = preset.bars[index] ?? 20;
            bar.setAttribute("y", String(140 - height));
            bar.setAttribute("height", String(height));
            bar.setAttribute("fill", preset.color);
        });
        preset.metrics.forEach((metric, index) => {
            if (metricLabels[index]) metricLabels[index].textContent = metric.label;
            if (metricValues[index]) metricValues[index].textContent = metric.value;
            if (metricUnits[index]) metricUnits[index].textContent = metric.unit;
        });
        modeButtons.forEach((button) => {
            const active = button.dataset.telemetryMode === mode;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
        });
        updateReactor();
    };

    modeButtons.forEach((button) => {
        button.addEventListener(
            "click",
            () => updateTelemetryMode(button.dataset.telemetryMode as TelemetryMode),
            { signal: listenerController.signal },
        );
    });

    reactorSlider.addEventListener(
        "input",
        () => {
            reactorLoad = Number(reactorSlider.value);
            updateReactor();
        },
        { signal: listenerController.signal },
    );

    alertToggle.addEventListener(
        "click",
        () => {
            alertActive = !alertActive;
            panel.dataset.alert = String(alertActive);
            alertToggle.setAttribute("aria-pressed", String(alertActive));
            alertToggle.textContent = alertActive ? "Clear Alert" : "Trigger Alert";
            if (stateLabel) stateLabel.textContent = alertActive ? "REACTOR LOAD ALERT" : "NOMINAL";
            updateStatusLights();
            requestPanelRefresh();
        },
        { signal: listenerController.signal },
    );

    updateTelemetryMode("orbital");
    updateStatusLights();
    requestPanelRefresh();

    let elapsed = 0;
    onBeforeRender(scene, (deltaMs) => {
        if (reducedMotion || !alertActive) return;
        elapsed += Math.min(deltaMs, 100) / 1000;
        updateStatusLights(0.74 + Math.sin(elapsed * 5.2) * 0.26);
    });

    let running = true;
    let disposed = false;
    await startEngine(engine);
    const unbindVisibility = bindVisibilityPause(
        () => {
            if (!running || disposed) return;
            stopEngine(engine);
            running = false;
        },
        () => {
            if (running || disposed) return;
            void startEngine(engine);
            running = true;
        },
    );
    if (document.hidden) {
        stopEngine(engine);
        running = false;
    }

    const dispose = (): void => {
        if (disposed) return;
        disposed = true;
        unbindVisibility();
        listenerController.abort();
        stopEngine(engine);
        running = false;
        detachControls();
        disposeHtmlTexture(htmlTexture);
        disposeScene(scene);
        disposeEngine(engine);
        if (polyfillInstalled) polyfillApi.uninstall();
    };
    window.addEventListener("pagehide", dispose, { once: true });
}

void main().catch((error: unknown) => {
    console.error(error);
    showFallback(
        "fallback",
        "Could not start the orbital console",
        error instanceof Error ? error.message : String(error),
    );
});
