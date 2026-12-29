import * as pc from 'playcanvas';

/**
 * Attach optional PBR texture maps to a PlayCanvas StandardMaterial.
 *
 * PlayCanvas consumes gloss/smoothness in its gloss map. The game's authored
 * grayscale maps are roughness (black = smooth, white = rough), so glossInvert
 * is enabled to convert roughness to gloss at sampling time.
 */
export interface PbrTextureSet {
    albedo?: pc.Texture;
    normal?: pc.Texture;
    roughness?: pc.Texture;
}

export function applyPbrTextureSet(material: pc.StandardMaterial, maps: PbrTextureSet): pc.StandardMaterial {
    if (maps.albedo) {
        material.diffuseMap = maps.albedo;
        material.diffuseMapTiling.set(1, 1);
    }
    if (maps.normal) {
        material.normalMap = maps.normal;
        material.normalMapTiling.set(1, 1);
    }
    if (maps.roughness) {
        material.glossMap = maps.roughness;
        material.glossMapChannel = 'r';
        material.glossInvert = true;
    }
    material.update();
    return material;
}

/** Configure a map-ready PBR material before optional texture assets are loaded. */
export function createMapReadyMaterial(color: pc.Color, roughness: number, metalness = 0): pc.StandardMaterial {
    const result = new pc.StandardMaterial();
    result.diffuse = color;
    result.useMetalness = true;
    result.metalness = metalness;
    result.gloss = 1 - Math.max(0, Math.min(1, roughness));
    result.glossInvert = false;
    result.update();
    return result;
}
