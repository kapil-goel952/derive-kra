# Sprite material textures

Drop your sprite material image triplets here:

- `name.png` — base colour / albedo
- `name_normal.png` — tangent-space normal map (flat normal is RGB 128, 128, 255)
- `name_roughness.png` — grayscale roughness (black = smooth, white = rough)

The game helper loads the latter two files automatically when you call `loadMaterial('/materials/name.png')`.

See [the 2D lit sprite guide](../../docs/2D_LIT_SPRITES.md) for DirectX/OpenGL normal-map orientation and smoothness-map inversion.
