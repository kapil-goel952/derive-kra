import assert from 'node:assert/strict';

import {
    LIT_SPRITE_FRAGMENT_SHADER,
    LIT_SPRITE_VERTEX_SHADER,
    deriveCompanionTextureUrl,
    getLitSpriteTextureUrls
} from '../src/game/rendering/lit-sprite-renderer.ts';

assert.equal(
    deriveCompanionTextureUrl('/materials/car.png', '_normal'),
    '/materials/car_normal.png'
);
assert.equal(
    deriveCompanionTextureUrl('/materials/car.png', '_roughness'),
    '/materials/car_roughness.png'
);
assert.equal(
    deriveCompanionTextureUrl('/materials/vehicle.sprite.webp?rev=4#preview', '_normal'),
    '/materials/vehicle.sprite_normal.webp?rev=4#preview'
);
assert.equal(
    deriveCompanionTextureUrl('textures/stone', '_roughness'),
    'textures/stone_roughness'
);

const urls = getLitSpriteTextureUrls('/materials/road-sign.png');
assert.deepEqual(urls, {
    baseColorUrl: '/materials/road-sign.png',
    normalUrl: '/materials/road-sign_normal.png',
    roughnessUrl: '/materials/road-sign_roughness.png'
});

const overridden = getLitSpriteTextureUrls('/materials/road-sign.png', {
    normalUrl: '/maps/road-sign-n.png',
    roughnessUrl: '/maps/road-sign-r.png'
});
assert.equal(overridden.normalUrl, '/maps/road-sign-n.png');
assert.equal(overridden.roughnessUrl, '/maps/road-sign-r.png');
assert.throws(() => getLitSpriteTextureUrls('  '), RangeError);

for (const uniform of [
    'u_baseColor',
    'u_normalMap',
    'u_roughnessMap',
    'u_lightPosition',
    'u_lightHeight',
    'u_lightRadius',
    'u_invertRoughness',
    'u_normalYSign'
]) {
    assert.ok(
        LIT_SPRITE_FRAGMENT_SHADER.includes(uniform),
        `fragment shader should support ${uniform}`
    );
}

assert.ok(LIT_SPRITE_FRAGMENT_SHADER.includes('u_roughnessMap'));
assert.ok(LIT_SPRITE_FRAGMENT_SHADER.includes('shininess'));
assert.ok(LIT_SPRITE_FRAGMENT_SHADER.includes('specularTerm'));
assert.ok(LIT_SPRITE_VERTEX_SHADER.includes('a_uv'));

console.log('Lit-sprite tests passed: companion texture naming, explicit overrides and normal/roughness/light shader uniforms.');
