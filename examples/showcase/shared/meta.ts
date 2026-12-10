export interface ExampleMeta {
    id: "studio" | "compute" | "html-in-canvas" | "underglass";
    title: string;
    model: string;
    modelId: string;
    engine: string;
    skills: readonly string[];
    mcpTools: readonly string[];
    prompt: string;
    sourceUrl: string;
    path: string;
}

export const EXAMPLES: Record<ExampleMeta["id"], ExampleMeta> = {
    studio: {
        id: "studio",
        title: "Visual Polish Studio",
        model: "Gemini 4 Neon",
        modelId: "gemini-4-neon",
        engine: "Babylon Lite 1.44.0 (WebGPU)",
        skills: [
            "babylon-core-rules",
            "web-3d-visual-polish",
            "web-3d-controls-and-cameras",
            "lite-lights-shadows",
            "lite-materials",
            "web-3d-app-integration",
        ],
        mcpTools: ["get_babylon_lite_api"],
        prompt: "Build a Babylon Lite visual polish studio showcase with a sculpted clearcoat ceramic core and brushed-brass kinetic gimbals on a plinth, procedural sky IBL with live Morning Studio / Golden Hour / Cobalt Dusk lighting moods, PCF directional shadows, volumetric fog with sun shafts and floating dust motes, bounded ArcRotateCamera with smooth interruptible hotspot transitions, Q/E keyboard orbit, a projected 3D callout pin, reduced-motion support, tab-visibility pausing, and a WebGPU fallback.",
        sourceUrl: "https://github.com/RaananW/Web3DSkills/tree/main/examples/showcase/studio",
        path: "./studio/",
    },
    compute: {
        id: "compute",
        title: "WebGPU Compute Wave Field",
        model: "Gemini 4 Neon",
        modelId: "gemini-4-neon",
        engine: "Babylon Lite 1.44.0 (WebGPU Compute + WGSL)",
        skills: [
            "babylon-core-rules",
            "lite-compute",
            "lite-wgsl-shaders",
            "lite-performance",
            "web-3d-app-integration",
        ],
        mcpTools: ["search_babylon_lite_api", "get_babylon_lite_api", "validate_wgsl"],
        prompt: "Build a Babylon Lite WebGPU compute showcase that synthesizes a 96x96 (9,216-vertex) animated interference and vortex height field plus analytic surface normals every frame in a GPU storage buffer, renders it in a single draw call via createMeshFromStorageBuffer and a custom WGSL ShaderMaterial with specular highlights, Fresnel rim glow, grid contours, and selectable palettes (Arctic Cyan, Solar Flare, Emerald Flux), plus interactive amplitude/frequency/swirl sliders and pause support. Validate both shaders with the web3d-skills MCP WGSL compiler.",
        sourceUrl: "https://github.com/RaananW/Web3DSkills/tree/main/examples/showcase/compute",
        path: "./compute/",
    },
    "html-in-canvas": {
        id: "html-in-canvas",
        title: "HTML-in-Canvas 3D Orbital Console",
        model: "GPT-5.6 Sol",
        modelId: "gpt-5.6-sol",
        engine: "Babylon Lite 1.44.0 + @underglass/html-in-canvas-polyfill",
        skills: [
            "babylon-core-rules",
            "web-3d-html-in-canvas",
            "lite-lights-shadows",
            "web-3d-visual-polish",
            "web-3d-app-integration",
        ],
        mcpTools: ["get_babylon_lite_api"],
        prompt: "Build an interactive 3D Orbital Mission Console in Babylon Lite using the web-3d-html-in-canvas, babylon-core-rules, lite-lights-shadows, web-3d-visual-polish, and web-3d-app-integration skills. Render a real CSS-styled HTML telemetry dashboard onto a lit, shadowed 3D console screen using createHtmlTexture and @underglass/html-in-canvas-polyfill (installed lazily when !hasNativeSupport()), with an automatic SVG fallback. Include interactive controls to switch telemetry modes (Orbital, Thermal, Power), adjust reactor load with a slider, and trigger a live alert state that mutates the DOM and updates the 3D screen in real time, plus a live badge showing Native HTML-in-Canvas vs Polyfill vs SVG Fallback.",
        sourceUrl: "https://github.com/RaananW/Web3DSkills/tree/main/examples/showcase/html-in-canvas",
        path: "./html-in-canvas/",
    },
    underglass: {
        id: "underglass",
        title: "Underglass GPU-Presented React UI",
        model: "GPT-5.6 Sol",
        modelId: "gpt-5.6-sol",
        engine: "Underglass 0.9.0 (@underglass/react + @underglass/core) + React 19",
        skills: ["web-3d-underglass-ui", "web-3d-app-integration"],
        mcpTools: [],
        prompt: "Build a live interactive Underglass GPU-presented React UI showcase using @underglass/react, @underglass/core, and @underglass/html-in-canvas-polyfill following the web-3d-underglass-ui and web-3d-app-integration skills. Present one live React 19 DOM tree through WebGPU with: (1) a decorative full-stage WGSL aurora backdrop layer (defineEffect + setEffects), (2) three sibling top-level interactive <Surface> cards using contrast-protected custom WGSL setMaterial (interior.max <= 0.04), (3) interactive 3D perspective tilt presets and staggered transitionGroup choreography while keeping 100% native React inputs, sliders, checkboxes, text selection, and a <NativeOverlay> modal dialog, and (4) a live GPU/DOM mode status badge with automatic plain-DOM fallback.",
        sourceUrl: "https://github.com/RaananW/Web3DSkills/tree/main/examples/showcase/underglass",
        path: "./underglass/",
    },
};

export function mountExampleMeta(id: ExampleMeta["id"]): void {
    const meta = EXAMPLES[id];
    const triggers = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-open-meta]"));
    if (triggers.length === 0) return;

    const dialog = document.createElement("dialog");
    dialog.className = "meta-dialog";
    dialog.setAttribute("aria-label", `Prompt, model, and skills for ${meta.title}`);

    const skillBadges = meta.skills.map((s) => `<span class="skill-chip">${s}</span>`).join("");
    const mcpSection =
        meta.mcpTools.length > 0
            ? `<div class="meta-section">
                    <div class="meta-label">MCP Tools Used</div>
                    <div class="skill-chips">${meta.mcpTools
                        .map((t) => `<span class="skill-chip mcp-chip">${t}</span>`)
                        .join("")}</div>
               </div>`
            : "";

    dialog.innerHTML = `
        <div class="meta-card">
            <div class="meta-header">
                <div>
                    <div class="meta-eyebrow">Generated With Web3DSkills</div>
                    <h2>${meta.title}</h2>
                </div>
                <button type="button" class="hud-btn" data-close-meta aria-label="Close details">✕</button>
            </div>

            <div class="meta-grid">
                <div class="meta-kv">
                    <div class="meta-label">Model</div>
                    <div class="meta-value"><strong>${meta.model}</strong> <code>${meta.modelId}</code></div>
                </div>
                <div class="meta-kv">
                    <div class="meta-label">Runtime Stack</div>
                    <div class="meta-value">${meta.engine}</div>
                </div>
            </div>

            <div class="meta-section">
                <div class="meta-label">Skills Applied</div>
                <div class="skill-chips">${skillBadges}</div>
            </div>

            ${mcpSection}

            <div class="meta-section">
                <div class="meta-label-row">
                    <span class="meta-label">Prompt Used</span>
                    <button type="button" class="hud-btn" data-copy-prompt>Copy Prompt</button>
                </div>
                <blockquote class="meta-prompt"></blockquote>
            </div>

            <div class="meta-footer">
                <a class="pill" href="${meta.sourceUrl}" target="_blank" rel="noreferrer">View Source on GitHub ↗</a>
                <button type="button" class="hud-btn active" data-close-meta>Close</button>
            </div>
        </div>
    `;

    const promptEl = dialog.querySelector<HTMLElement>(".meta-prompt");
    if (promptEl) promptEl.textContent = meta.prompt;

    document.body.append(dialog);

    for (const trigger of triggers) {
        trigger.addEventListener("click", () => {
            if (!dialog.open) dialog.showModal();
        });
    }

    for (const closeBtn of dialog.querySelectorAll<HTMLButtonElement>("[data-close-meta]")) {
        closeBtn.addEventListener("click", () => dialog.close());
    }

    dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
    });

    const copyBtn = dialog.querySelector<HTMLButtonElement>("[data-copy-prompt]");
    copyBtn?.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(meta.prompt);
            copyBtn.textContent = "Copied!";
            window.setTimeout(() => {
                copyBtn.textContent = "Copy Prompt";
            }, 1400);
        } catch {
            copyBtn.textContent = "Select & Copy";
        }
    });
}
