# PBRMaterial extensions (Babylon.js 9.x)

Each extension is a sub-object on `PBRMaterial` and is off by default. Defaults below are read from
`@babylonjs/core` 9.38. Colors are `Color3`, directions `Vector2`, textures `BaseTexture | null`.

Code here is a fragment: `material` is a `PBRMaterial` that already has `metallic` and `roughness`
set. See `assets/main.ts` for a compiled example with clear coat, sheen and anisotropy.

## Clear coat (`material.clearCoat`)

A thin glossy layer over the base: car paint, lacquered wood, coated plastic.

| Property | Default | Meaning |
|---|---|---|
| `isEnabled` | `false` | Turns the layer on |
| `intensity` | `1` | Layer strength |
| `roughness` | `0` | Layer roughness (independent of the base roughness) |
| `indexOfRefraction` | `1.5` | Coat IOR |
| `texture`, `textureRoughness` | `null` | Intensity and roughness maps |
| `bumpTexture` | `null` | Separate normal map for the coat (orange-peel paint) |
| `isTintEnabled`, `tintColor`, `tintThickness`, `tintColorAtDistance` | `false`, white, `1`, `1` | Colored coat |

```ts no-check
material.clearCoat.isEnabled = true;
material.clearCoat.roughness = 0.05;
```

## Sheen (`material.sheen`)

Soft rim highlight for cloth and velvet.

| Property | Default | Meaning |
|---|---|---|
| `isEnabled` | `false` | |
| `intensity` | `1` | |
| `color` | white | Sheen color |
| `roughness` | `null` | `null` uses the material's roughness |
| `albedoScaling` | `false` | Layer the sheen so its strength doesn't depend on the base color |
| `linkSheenWithAlbedo` | `false` | Derive the sheen from the albedo; ignores `roughness` |
| `texture`, `textureRoughness` | `null` | Color and roughness maps |

## Anisotropy (`material.anisotropy`)

Stretched highlights on brushed metal, hair and vinyl records.

| Property | Default | Meaning |
|---|---|---|
| `isEnabled` | `false` | |
| `intensity` | `1` | |
| `direction` | `Vector2(1, 0)` | Stretch direction in tangent space (U axis) |
| `texture` | `null` | Direction and strength map |
| `legacy` | `true` | Keeps the pre-6.4 behavior; set `false` for the current model |

## Iridescence (`material.iridescence`)

Thin-film color shift: soap bubbles, oil slicks, beetle shells.

| Property | Default | Meaning |
|---|---|---|
| `isEnabled` | `false` | |
| `intensity` | `1` | |
| `indexOfRefraction` | `1.3` | Film IOR |
| `minimumThickness`, `maximumThickness` | `100`, `400` | Film thickness range in nanometers |
| `texture`, `thicknessTexture` | `null` | Intensity and thickness maps |

## Subsurface (`material.subSurface`)

Two independent effects, each with its own switch.

**Refraction (glass, water, gems).** The material stays opaque and shows a refracted image of
`scene.environmentTexture`, or of `subSurface.refractionTexture` when you set one. Other meshes
behind the glass don't appear unless you render them into that texture.

```ts no-check
glass.metallic = 0;
glass.roughness = 0.05;
glass.subSurface.isRefractionEnabled = true;
glass.subSurface.indexOfRefraction = 1.5; // default
glass.subSurface.tintColor = new Color3(0.85, 0.95, 1);
```

| Property | Default | Meaning |
|---|---|---|
| `isRefractionEnabled` | `false` | |
| `refractionIntensity` | `1` | |
| `indexOfRefraction` | `1.5` | |
| `refractionTexture` | `null` | Falls back to `scene.environmentTexture` |
| `linkRefractionWithTransparency` | `false` | Let `material.alpha` drive refraction strength |
| `useAlbedoToTintRefraction` | `false` | Tint with the albedo color |
| `tintColor`, `tintColorAtDistance` | white, `1` | Volume absorption color |

**Translucency (wax, skin, leaves, thin fabric).** Light from behind passes through thin parts.

```ts no-check
wax.subSurface.isTranslucencyEnabled = true;
wax.subSurface.translucencyIntensity = 0.8;
wax.subSurface.tintColor = new Color3(1, 0.6, 0.4);
wax.subSurface.minimumThickness = 0.5; // the thickness used when there's no thicknessTexture
```

| Property | Default | Meaning |
|---|---|---|
| `isTranslucencyEnabled` | `false` | |
| `translucencyIntensity` | `1` | |
| `minimumThickness`, `maximumThickness` | `0`, `1` | Thickness range; `minimumThickness` is used when there's no map |
| `thicknessTexture` | `null` | Thickness in the red channel (green with `useGltfStyleTextures`) |
| `translucencyColor` | `null` | Color of transmitted light |
