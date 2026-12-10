---
name: babylonjs-audio
description: Add sound to Babylon.js (@babylonjs/core) apps using AudioEngineV2 - creating and unlocking the Web Audio engine on a user gesture, static and streaming sounds, shared buffers, mixer buses and volume ramps, 3D spatial sound attached to meshes with the listener on the camera, frequency analyzers, microphone input, and disposal. Use when adding sound effects, music, positional 3D audio, volume buses, audio visualizers, or unmute controls to a Babylon.js scene, or when legacy Sound / Engine.audioEngine code fails browser autoplay policies.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-10"
---

# Audio V2 in Babylon.js

Use Babylon.js only when Babylon Lite can't do the job (`choose-babylon-engine`). For WebGPU-only
apps without Babylon.js-only requirements, use `lite-audio` instead.

Always use **Audio V2** (`@babylonjs/core/AudioV2/...`) in new Babylon.js 9 code. Legacy
`Sound`, `SoundTrack`, and `Engine.audioEngine` are deprecated and tie audio to the render engine's
lifecycle.

## 1. Create and unlock the audio engine

Browsers block audio output until a user gesture. Create the engine asynchronously with
`CreateAudioEngineAsync`, wire your UI unlock handler to `audioEngine.unlockAsync()`, and load
sounds without blocking scene startup:

```ts
import { CreateAudioEngineAsync } from "@babylonjs/core/AudioV2/webAudio/webAudioEngine";
import type { AudioEngineV2 } from "@babylonjs/core/AudioV2/abstractAudio/audioEngineV2";
import type { Camera } from "@babylonjs/core/Cameras/camera";

export async function initAudio(camera: Camera): Promise<AudioEngineV2> {
    const audioEngine = await CreateAudioEngineAsync({
        volume: 1,
        listenerEnabled: true,
        listenerAutoUpdate: true,
    });

    // Attach the 3D audio listener to the active camera
    audioEngine.listener.attach(camera);

    // Wait for the first user gesture before starting audio
    await audioEngine.unlockAsync();
    return audioEngine;
}
```

Pass `{ resumeOnInteraction: true }` (enabled by default) or trigger `audioEngine.unlockAsync()`
inside a click/pointerdown handler if you want explicit "Unmute / Start Audio" UI control.

## 2. Static sounds, streaming music, and shared buffers

- Use `audioEngine.createSoundAsync(name, url, options)` for short, low-latency sound effects
  decoded fully into memory (UI clicks, impacts, footsteps). Pass an array of URLs
  (`["sfx.ogg", "sfx.mp3"]`) so Babylon picks the first codec the browser supports.
- Use `audioEngine.createStreamingSoundAsync(name, url, options)` for long music tracks or ambient
  loops so playback starts without decoding the entire file into RAM.
- Use `audioEngine.createSoundBufferAsync(url)` once and pass the `StaticSoundBuffer` to multiple
  `createSoundAsync` calls when many enemies or objects share the same clip.

## 3. Mixer buses, volume ramps, and 3D spatial audio

Group sounds into `AudioBus` channels (music, SFX, voice) so a settings slider or mute button
controls an entire category cleanly, with smooth click-free volume ramps (`setVolume`):

```ts
import { AudioParameterRampShape } from "@babylonjs/core/AudioV2/audioParameter";
import type { AudioEngineV2 } from "@babylonjs/core/AudioV2/abstractAudio/audioEngineV2";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";

export async function setupMixerAndSpatialSound(
    audioEngine: AudioEngineV2,
    emitterMesh: AbstractMesh
): Promise<() => void> {
    const musicBus = await audioEngine.createBusAsync("music", { volume: 0.6 });
    const sfxBus = await audioEngine.createBusAsync("sfx", { volume: 0.9 });

    const music = await audioEngine.createStreamingSoundAsync("bgm", "/audio/theme.mp3", {
        loop: true,
        outBus: musicBus,
    });
    music.play();

    // Smoothly fade music down over 1.2 seconds without pops
    musicBus.setVolume(0.25, {
        duration: 1.2,
        shape: AudioParameterRampShape.Logarithmic,
    });

    const engineHum = await audioEngine.createSoundAsync("hum", "/audio/hum.ogg", {
        loop: true,
        outBus: sfxBus,
        spatialEnabled: true,
        spatialAutoUpdate: true,
        spatialDistanceModel: "inverse",
        spatialMinDistance: 2,
        spatialRolloffFactor: 1.5,
        spatialPanningModel: "HRTF",
    });
    engineHum.spatial.attach(emitterMesh);
    engineHum.play();

    return () => {
        engineHum.dispose();
        music.dispose();
        sfxBus.dispose();
        musicBus.dispose();
    };
}
```

## 4. Frequency analyzers and microphone input

Enable an analyzer on any sound or bus (`analyzerEnabled: true`, `analyzerFFTSize: 256`) to drive
audio-reactive meshes or shaders, and read `getByteFrequencyData()` (0–255) or
`getFloatFrequencyData()` inside `scene.onBeforeRenderObservable`:

```ts
import type { AudioEngineV2 } from "@babylonjs/core/AudioV2/abstractAudio/audioEngineV2";
import type { StaticSound } from "@babylonjs/core/AudioV2/abstractAudio/staticSound";

export async function createAnalyzedTrack(
    audioEngine: AudioEngineV2,
    url: string
): Promise<{ sound: StaticSound; sampleBass: () => number }> {
    const sound = await audioEngine.createSoundAsync("track", url, {
        loop: true,
        analyzerEnabled: true,
        analyzerFFTSize: 256,
        analyzerSmoothing: 0.8,
    });
    sound.play();

    return {
        sound,
        sampleBass() {
            const bins = sound.analyzer.getByteFrequencyData();
            if (bins.length < 4) return 0;
            return (bins[0] + bins[1] + bins[2] + bins[3]) / (4 * 255);
        },
    };
}
```

For live microphone capture, call `await audioEngine.createMicrophoneSoundSourceAsync("mic")`—note
that microphone sources set `outBusAutoDefault: false` by default to prevent speaker feedback loops,
so analyze them directly or connect them intentionally.

## 5. Disposal

Audio V2 is decoupled from `Scene`, so `scene.dispose()` does **not** dispose `AudioEngineV2`. Call
`audioEngine.dispose()` explicitly during app teardown (for example, in your React/Vue cleanup) to
close the `AudioContext` and release all sounds, buses, and attached node observers.

## Don't

- Don't use legacy `Sound`, `SoundTrack`, or `Engine.audioEngine` in new Babylon.js 9 code; use
  `CreateAudioEngineAsync` from `@babylonjs/core/AudioV2/webAudio/webAudioEngine`.
- Don't decode long background music with `createSoundAsync`—use `createStreamingSoundAsync`.
- Don't forget `audioEngine.listener.attach(camera)` when using spatial sounds, or 3D sounds will
  always measure distance from the world origin `(0, 0, 0)`.
- Don't assume `scene.dispose()` cleans up `AudioEngineV2`; always call `audioEngine.dispose()`.
- Don't call `setVolume` with a new ramp while another ramp is still running on the same node—wait
  or cancel first, as overlapping ramps throw.
