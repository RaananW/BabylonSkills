# Agent instructions for this repository

This repository publishes Agent Skills for Babylon Lite and Babylon.js. When working here:

- `skills/` is the only hand-written source of skill content. Everything listed under "Generated
  files" in CONTRIBUTING.md is produced by `pnpm gen:api-index` and `pnpm build:adapters`. Regenerate
  those files instead of editing them.
- Follow CONTRIBUTING.md for skill naming, frontmatter, code-fence flags and version bumps.
- Verify every engine API against the installed type definitions in `node_modules/@babylonjs/lite`
  and `node_modules/@babylonjs/core` before writing it into a skill.
- Run `pnpm check` before finishing. It must pass.
- When asked to re-verify skills after an engine update, follow "Re-verifying a skill" in
  CONTRIBUTING.md. To bump engines, use `pnpm update:engines` rather than editing versions by hand.
- Repository owner and package names are provisional. Keep them only in `config/project.json`.
