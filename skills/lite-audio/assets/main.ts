import {
    addToScene,
    attachControl,
    attachSpatialTarget,
    createArcRotateCamera,
    createAudioBusAsync,
    createAudioEngineAsync,
    createEngine,
    createGround,
    createHemisphericLight,
    createSceneContext,
    createSoundAsync,
    createSphere,
    createStandardMaterial,
    createUnmuteUI,
    enableSpatial,
    onBeforeRender,
    playSound,
    registerScene,
    setBusVolume,
    startEngine,
    stopSound,
    unlockAudioEngineAsync,
    updateSpatialAudio,
    type AudioEngine,
} from "@babylonjs/lite";

/** A two-second looping "engine hum" generated in code, so the example needs no audio files. */
function createHumBuffer(audio: AudioEngine): AudioBuffer {
    const sampleRate = audio.audioContext.sampleRate;
    const buffer = audio.audioContext.createBuffer(1, sampleRate * 2, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
        const t = i / sampleRate;
        // 110 Hz and 165 Hz whole cycles in two seconds, so the loop is seamless.
        data[i] = 0.3 * Math.sin(2 * Math.PI * 110 * t) + 0.15 * Math.sin(2 * Math.PI * 165 * t);
    }
    return buffer;
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 3, 14, { x: 0, y: 0, z: 0 });
    addToScene(scene, camera);
    attachControl(camera, canvas, scene);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1));

    const ground = createGround(engine, { width: 20, height: 20 });
    const groundMaterial = createStandardMaterial();
    groundMaterial.diffuseColor = [0.2, 0.22, 0.26];
    ground.material = groundMaterial;
    addToScene(scene, ground);

    const speaker = createSphere(engine, { diameter: 0.8, segments: 24 });
    const speakerMaterial = createStandardMaterial();
    speakerMaterial.diffuseColor = [1, 0.5, 0.1];
    speakerMaterial.emissiveColor = [0.4, 0.15, 0];
    speaker.material = speakerMaterial;
    addToScene(scene, speaker);

    // The audio context starts suspended until a user gesture; the unmute button shows until then.
    const audio = await createAudioEngineAsync();
    createUnmuteUI(audio);

    const sfx = await createAudioBusAsync(audio, "sfx", { volume: 0.8 });
    const hum = await createSoundAsync(audio, createHumBuffer(audio), { loop: true, outBus: sfx });

    // The sound follows the orbiting mesh and the listener ("ears") follows the camera.
    enableSpatial(hum, { attachedTo: speaker, distanceModel: "inverse", minDistance: 2, rolloffFactor: 1.5 });
    attachSpatialTarget(audio, camera);

    let t = 0;
    onBeforeRender(scene, (deltaMs) => {
        t += deltaMs / 1000;
        speaker.position.set(Math.cos(t * 0.8) * 6, 0.6, Math.sin(t * 0.8) * 6);
        updateSpatialAudio(audio); // push the new mesh and camera transforms to Web Audio
    });

    const button = document.createElement("button");
    button.textContent = "Play";
    button.style.cssText = "position:absolute;left:16px;bottom:16px;padding:8px 16px";
    document.body.append(button);
    let playing = false;
    button.addEventListener("click", () => {
        void unlockAudioEngineAsync(audio); // resume inside the user gesture
        if (playing) {
            stopSound(hum);
        } else {
            playSound(hum);
        }
        playing = !playing;
        button.textContent = playing ? "Stop" : "Play";
    });

    const volume = document.createElement("input");
    volume.type = "range";
    volume.min = "0";
    volume.max = "1";
    volume.step = "0.01";
    volume.value = "0.8";
    volume.style.cssText = "position:absolute;left:100px;bottom:20px";
    volume.addEventListener("input", () => setBusVolume(sfx, Number(volume.value), { duration: 0.1 }));
    document.body.append(volume);

    await registerScene(scene);
    await startEngine(engine);
}

main().catch(console.error);
