import {
    AcesToneMapping,
    addToScene,
    attachGeospatialControls,
    createBox,
    createDirectionalLight,
    createEngine,
    createGeospatialCamera,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    createSphere,
    createTorus,
    disposeEngine,
    disposeScene,
    flyGeospatialCameraToAsync,
    registerScene,
    setGeospatialOrientation,
    setPbrEmissive,
    setThinInstances,
    startEngine,
    stopEngine,
    type Vec3,
} from "@babylonjs/lite";

const PLANET_RADIUS = 100;

const CITIES: Record<string, { lat: number; lon: number; label: string }> = {
    seattle: { lat: 47.6, lon: -122.3, label: "Seattle" },
    tokyo: { lat: 35.7, lon: 139.7, label: "Tokyo" },
    zurich: { lat: 47.4, lon: 8.5, label: "Zurich" },
    sydney: { lat: -33.9, lon: 151.2, label: "Sydney" },
};

function latLonToEcef(latDeg: number, lonDeg: number, radius: number): Vec3 {
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180;
    const cosLat = Math.cos(lat);
    return {
        x: radius * cosLat * Math.cos(lon),
        y: radius * Math.sin(lat),
        z: radius * cosLat * Math.sin(lon),
    };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    if (!("gpu" in navigator)) return;

    const engine = await createEngine(canvas, {
        msaaSamples: 4,
        useHighPrecisionMatrix: true,
        useFloatingOrigin: true,
    });
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.03, g: 0.05, b: 0.1, a: 1 };
    scene.imageProcessing = {
        exposure: 1.05,
        contrast: 1.06,
        toneMappingEnabled: true,
        toneMapping: AcesToneMapping,
    };

    const camera = createGeospatialCamera({ planetRadius: PLANET_RADIUS });
    setGeospatialOrientation(camera, {
        center: latLonToEcef(CITIES.seattle!.lat, CITIES.seattle!.lon, PLANET_RADIUS),
        radius: PLANET_RADIUS * 2.1,
        pitch: 0.45,
        yaw: 0.2,
    });
    addToScene(scene, camera);
    const detachControls = attachGeospatialControls(camera, canvas, scene, {
        zoomToCursor: true,
        doubleTapAnimationDurationMs: 650,
    });

    const hemi = createHemisphericLight([0, 1, 0], 0.55);
    hemi.groundColor = [0.08, 0.12, 0.2];
    addToScene(scene, hemi);

    const sun = createDirectionalLight([-0.7, -0.4, -0.6], 2.2);
    addToScene(scene, sun);

    const globe = createSphere(engine, { diameter: PLANET_RADIUS * 2, segments: 64 });
    globe.material = createPbrMaterial({
        baseColorFactor: [0.11, 0.32, 0.58, 1],
        metallicFactor: 0.05,
        roughnessFactor: 0.55,
    });
    addToScene(scene, globe);

    const equatorRing = createTorus(engine, {
        diameter: PLANET_RADIUS * 2.04,
        thickness: 0.45,
        tessellation: 96,
    });
    const ringMat = createPbrMaterial({
        baseColorFactor: [0.35, 0.65, 0.95, 1],
        metallicFactor: 0.2,
        roughnessFactor: 0.35,
    });
    setPbrEmissive(ringMat, [0.12, 0.28, 0.5]);
    equatorRing.material = ringMat;
    addToScene(scene, equatorRing);

    // Scatter thin-instanced landmark beacons across the globe surface.
    const beacon = createBox(engine, { width: 2.2, height: 2.2, depth: 2.2 });
    const beaconMat = createPbrMaterial({
        baseColorFactor: [1.0, 0.72, 0.25, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.3,
    });
    setPbrEmissive(beaconMat, [0.7, 0.35, 0.08]);
    beacon.material = beaconMat;

    const points: Vec3[] = Object.values(CITIES).map((c) => latLonToEcef(c.lat, c.lon, PLANET_RADIUS + 1.2));
    for (let i = 0; i < 60; i++) {
        const lat = ((i * 37) % 140) - 70;
        const lon = ((i * 73) % 360) - 180;
        points.push(latLonToEcef(lat, lon, PLANET_RADIUS + 1.1));
    }

    const matrices = new Float32Array(points.length * 16);
    points.forEach((p, idx) => {
        const base = idx * 16;
        matrices[base] = 1;
        matrices[base + 5] = 1;
        matrices[base + 10] = 1;
        matrices[base + 12] = p.x;
        matrices[base + 13] = p.y;
        matrices[base + 14] = p.z;
        matrices[base + 15] = 1;
    });
    setThinInstances(beacon, matrices, points.length);
    addToScene(scene, beacon);

    await registerScene(scene);

    for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-city]")) {
        button.addEventListener("click", () => {
            const city = CITIES[button.dataset.city ?? ""];
            if (!city) return;
            void flyGeospatialCameraToAsync(camera, scene, {
                center: latLonToEcef(city.lat, city.lon, PLANET_RADIUS),
                radius: PLANET_RADIUS * 1.1,
                pitch: 0.65,
                yaw: 0.2,
                durationMs: 1200,
                centerHopScale: 0.35,
            });
        });
    }

    startEngine(engine);

    window.addEventListener("beforeunload", () => {
        detachControls();
        stopEngine(engine);
        disposeScene(scene);
        disposeEngine(engine);
    });
}

void main();
