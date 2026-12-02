# Eval run 2026-12-02: phase 2 merged state

27 skills, one prompt per skill, two models, `skills` vs `skills+mcp` (MCP v1 with validate_wgsl):

| Model | Condition | All checks pass | Compiles | Right engine | Expected APIs | Avg time |
|---|---|---|---|---|---|---|
| gpt-5.6-luna | skills | 89% | 89% | 100% | 100% | 21s |
| gpt-5.6-luna | skills+mcp | 96% | 96% | 100% | 100% | 28s |
| claude-sonnet-5.5 | skills | 93% | 93% | 100% | 100% | 14s |
| claude-sonnet-5.5 | skills+mcp | 100% | 100% | 100% | 100% | 17s |

Per-session `none` vs `skills` runs on the new skills (3 prompts each):
porting 33–78% → 89–100%, Lite coverage (XR, particles, UI, audio) 0–8% → 83–92%,
Babylon.js fallback 33–89% → 78–100%.

Follow-up fixes from the failures: a "calls agents get wrong most" compiled example in
lite-api-reference, the call shape for mesh factories in lite-scene-composition, PBR emissive
for bloom and exact TAA option names in lite-postprocess, pickedMesh narrowing, and
nearPlane/farPlane in the three.js port. Skills-only remaining errors are mostly cases where the model
did not load the relevant skill; MCP validation catches those.
