export function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function showFallback(overlayId: string, title: string, detail: string): void {
    const overlay = document.getElementById(overlayId);
    if (!overlay) return;
    const titleEl = overlay.querySelector("[data-fallback-title]");
    const detailEl = overlay.querySelector("[data-fallback-detail]");
    if (titleEl) titleEl.textContent = title;
    if (detailEl) detailEl.textContent = detail;
    overlay.hidden = false;
}

export function bindVisibilityPause(pause: () => void, resume: () => void): () => void {
    const onVisibilityChange = () => {
        if (document.hidden) {
            pause();
        } else {
            resume();
        }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
}
