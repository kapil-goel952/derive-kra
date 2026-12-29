# 2D lit sprite materials

The game world currently renders through **Canvas 2D** in `src/main.ts`. Canvas 2D does not expose a programmable material or fragment-shader pipeline. The `LitSpriteRenderer` helper therefore uses a small, separate **WebGL 1** renderer for GPU-based 2D sprite lighting; the main driving renderer remains unchanged.

## Texture naming

Place matching, same-sized images in `public/materials/`:

```text
public/
  materials/
    vehicle.png
    vehicle_normal.png
    vehicle_roughness.png
```

Then load the base file; the helper finds the companion maps automatically:

```ts
const renderer = new LitSpriteRenderer(canvas);
await renderer.loadMaterial('/materials/vehicle.png');
renderer.render(light);
```

The URLs can also be supplied explicitly:

```ts
await renderer.loadMaterial('/materials/vehicle.png', {
    normalUrl: '/materials/vehicle_n.png',
    roughnessUrl: '/materials/vehicle_gloss.png',
    normalYConvention: 'opengl',
    roughnessMapKind: 'roughness'
});
```

## Map conventions

- **Base / albedo:** normal colour image; its alpha channel controls sprite transparency.
- **Normal:** tangent-space RGB. RGB values of 128, 128, 255 represent a flat surface. OpenGL (+Y up) is the default convention. Set `normalYConvention: 'directx'` for DirectX-style (+Y down) maps.
- **Roughness:** grayscale. Black (0) is smooth/polished and creates a tight highlight; white (1) is rough/matte and creates a broad, weak highlight.
- **Smoothness input:** if your grayscale map uses white = smooth, set `roughnessMapKind: 'smoothness'`; the shader inverts it to roughness.

The helper scales companion maps to the base texture dimensions when uploading, but matching dimensions and alignment are strongly recommended. Keep all three maps registered to the same UV/layout.

## Dynamic 2D light

`PointLight2D` takes its position in source texture pixels (origin at top-left), plus height, radius, intensity and linear RGB colour. `LitSpriteRenderer.render(light, settings)` updates the light uniforms and draws a lit quad. The fragment shader combines:

1. Diffuse response from the normal map.
2. Distance attenuation from the movable point light.
3. A Blinn–Phong-style specular highlight whose exponent and strength vary with roughness.

The interactive **2D LIGHT LAB** button in the game UI opens a sample material. Drag the cyan light marker around the panel to move the point light. The example base, normal and roughness maps are generated in code, so no external assets are required for the demo.

## Performance and integration notes

- The lab's WebGL render loop runs only while the panel is open.
- Use this helper for small/medium sprite materials, not for per-pixel lighting of the full 1920×1080 terrain or every roadside vector prop.
- The current car and scenery are drawn as Canvas 2D vector paths, not bitmap sprites. They are not automatically converted into lit sprites by this helper. To light an actual sprite, load its matching three textures and draw it with `LitSpriteRenderer` on a WebGL surface.
- If the project later moves its main scene to WebGL/PlayCanvas, the same map conventions and lighting math can be ported into the main sprite shader rather than running two renderers.
