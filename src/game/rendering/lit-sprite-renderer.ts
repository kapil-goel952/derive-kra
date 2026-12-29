export type NormalMapYConvention = 'opengl' | 'directx';
export type RoughnessMapKind = 'roughness' | 'smoothness';

export interface LitSpriteMaterialOptions {
    /** Defaults to sibling files named <base>_normal.<ext>. */
    normalUrl?: string;
    /** Defaults to sibling files named <base>_roughness.<ext>. */
    roughnessUrl?: string;
    /** OpenGL maps store +Y upwards; DirectX maps store +Y downwards. */
    normalYConvention?: NormalMapYConvention;
    /** Smoothness is the inverse of roughness and is converted in the shader. */
    roughnessMapKind?: RoughnessMapKind;
}

export interface PointLight2D {
    /** Light position in source-texture pixels, with (0, 0) at the top-left. */
    x: number;
    y: number;
    /** Height above the sprite plane, in source-texture pixels. */
    height: number;
    radius: number;
    intensity: number;
    /** Linear RGB values in the 0..1 range. */
    color: readonly [number, number, number];
}

export interface LitSpriteLightingSettings {
    ambient?: number;
    diffuseStrength?: number;
    specularStrength?: number;
}

export type LitSpriteImageSource = HTMLImageElement | HTMLCanvasElement;

export interface LitSpriteTextureUrls {
    baseColorUrl: string;
    normalUrl: string;
    roughnessUrl: string;
}

export function deriveCompanionTextureUrl(baseUrl: string, suffix: '_normal' | '_roughness'): string {
    const queryIndex = baseUrl.search(/[?#]/);
    const path = queryIndex >= 0 ? baseUrl.slice(0, queryIndex) : baseUrl;
    const query = queryIndex >= 0 ? baseUrl.slice(queryIndex) : '';
    const slashIndex = path.lastIndexOf('/');
    const dotIndex = path.lastIndexOf('.');
    const hasExtension = dotIndex > slashIndex;
    const stem = hasExtension ? path.slice(0, dotIndex) : path;
    const extension = hasExtension ? path.slice(dotIndex) : '';

    return `${stem}${suffix}${extension}${query}`;
}

/** Resolve a base sprite and its matching normal/roughness companion files. */
export function getLitSpriteTextureUrls(
    baseColorUrl: string,
    options: LitSpriteMaterialOptions = {}
): LitSpriteTextureUrls {
    if (!baseColorUrl.trim()) {
        throw new RangeError('A base sprite URL is required.');
    }

    return {
        baseColorUrl,
        normalUrl: options.normalUrl ?? deriveCompanionTextureUrl(baseColorUrl, '_normal'),
        roughnessUrl: options.roughnessUrl ?? deriveCompanionTextureUrl(baseColorUrl, '_roughness')
    };
}

export const LIT_SPRITE_VERTEX_SHADER = `
attribute vec2 a_position;
attribute vec2 a_uv;
varying vec2 v_uv;

void main(void) {
    v_uv = a_uv;
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const LIT_SPRITE_FRAGMENT_SHADER = `
precision mediump float;

uniform sampler2D u_baseColor;
uniform sampler2D u_normalMap;
uniform sampler2D u_roughnessMap;
uniform vec2 u_textureSize;
uniform vec2 u_lightPosition;
uniform float u_lightHeight;
uniform float u_lightRadius;
uniform float u_lightIntensity;
uniform vec3 u_lightColor;
uniform float u_ambient;
uniform float u_diffuseStrength;
uniform float u_specularStrength;
uniform float u_invertRoughness;
uniform float u_normalYSign;

varying vec2 v_uv;

void main(void) {
    vec4 albedo = texture2D(u_baseColor, v_uv);
    if (albedo.a <= 0.001) {
        gl_FragColor = vec4(0.0);
        return;
    }

    // Tangent-space RGB normal: [0, 1] is decoded to [-1, 1].
    // Flip Y for OpenGL-style maps because sprite pixels use a top-left origin.
    vec3 normal = texture2D(u_normalMap, v_uv).rgb * 2.0 - 1.0;
    normal.y *= u_normalYSign;
    normal = normalize(normal);

    // Grayscale map: black is smooth, white is rough. Smoothness maps invert.
    float mapValue = texture2D(u_roughnessMap, v_uv).r;
    float roughness = mix(mapValue, 1.0 - mapValue, u_invertRoughness);

    vec2 spritePixel = v_uv * u_textureSize;
    vec3 toLight = vec3(
        u_lightPosition - spritePixel,
        u_lightHeight
    );
    float lightDistance = length(toLight);
    float attenuation = pow(
        clamp(1.0 - lightDistance / max(u_lightRadius, 0.001), 0.0, 1.0),
        2.0
    );
    vec3 lightDirection = normalize(toLight);
    vec3 viewDirection = vec3(0.0, 0.0, 1.0);
    vec3 halfDirection = normalize(lightDirection + viewDirection);

    float diffuseTerm = max(dot(normal, lightDirection), 0.0);
    float gloss = 1.0 - roughness;
    float shininess = mix(112.0, 5.0, roughness * roughness);
    float specularTerm = pow(
        max(dot(normal, halfDirection), 0.0),
        shininess
    ) * gloss * gloss * u_specularStrength * attenuation;

    float diffuseLighting =
        u_ambient + diffuseTerm * u_lightIntensity * u_diffuseStrength * attenuation;
    vec3 litColor = albedo.rgb * diffuseLighting + u_lightColor * specularTerm;

    gl_FragColor = vec4(clamp(litColor, 0.0, 1.0), albedo.a);
}
`;

const REQUIRED_UNIFORMS = [
    'u_baseColor',
    'u_normalMap',
    'u_roughnessMap',
    'u_textureSize',
    'u_lightPosition',
    'u_lightHeight',
    'u_lightRadius',
    'u_lightIntensity',
    'u_lightColor',
    'u_ambient',
    'u_diffuseStrength',
    'u_specularStrength',
    'u_invertRoughness',
    'u_normalYSign'
] as const;

type UniformName = typeof REQUIRED_UNIFORMS[number];

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`Unable to load lit-sprite texture: ${url}`));
        image.src = url;
    });
}

function getSourceSize(source: LitSpriteImageSource): { width: number; height: number } {
    if (source instanceof HTMLImageElement) {
        return { width: source.naturalWidth, height: source.naturalHeight };
    }

    return { width: source.width, height: source.height };
}

function normalizeTextureSource(
    source: LitSpriteImageSource,
    width: number,
    height: number
): HTMLCanvasElement {
    const normalized = document.createElement('canvas');
    normalized.width = width;
    normalized.height = height;

    const context = normalized.getContext('2d');
    if (!context) throw new Error('Unable to create a canvas for sprite texture preparation.');

    context.clearRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);
    return normalized;
}

function compileShader(
    gl: WebGLRenderingContext,
    type: number,
    source: string
): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Unable to allocate a WebGL shader.');

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(shader) ?? 'Unknown shader compilation error.';
        gl.deleteShader(shader);
        throw new Error(message);
    }

    return shader;
}

function getRequiredUniform(
    gl: WebGLRenderingContext,
    program: WebGLProgram,
    name: UniformName
): WebGLUniformLocation {
    const location = gl.getUniformLocation(program, name);
    if (!location) throw new Error(`Missing required lit-sprite shader uniform: ${name}`);
    return location;
}

export class LitSpriteRenderer {
    private readonly gl: WebGLRenderingContext;
    private readonly program: WebGLProgram;
    private readonly vertexBuffer: WebGLBuffer;
    private readonly textures: [WebGLTexture, WebGLTexture, WebGLTexture];
    private readonly uniforms: Record<UniformName, WebGLUniformLocation>;
    private readonly positionAttribute: number;
    private readonly uvAttribute: number;
    private textureWidth = 0;
    private textureHeight = 0;
    private invertRoughness = false;
    private normalYSign = -1;
    private materialReady = false;
    private readonly canvas: HTMLCanvasElement;

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas;
        const gl = canvas.getContext('webgl', {
            alpha: true,
            antialias: false,
            premultipliedAlpha: false,
            powerPreference: 'low-power'
        });

        if (!gl) {
            throw new Error('WebGL is unavailable. The 2D lighting lab requires WebGL support.');
        }

        this.gl = gl;
        const vertexShader = compileShader(gl, gl.VERTEX_SHADER, LIT_SPRITE_VERTEX_SHADER);
        const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, LIT_SPRITE_FRAGMENT_SHADER);
        const program = gl.createProgram();

        if (!program) throw new Error('Unable to allocate a WebGL program.');

        gl.attachShader(program, vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.linkProgram(program);
        gl.deleteShader(vertexShader);
        gl.deleteShader(fragmentShader);

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const message = gl.getProgramInfoLog(program) ?? 'Unknown shader link error.';
            gl.deleteProgram(program);
            throw new Error(message);
        }

        this.program = program;
        this.positionAttribute = gl.getAttribLocation(program, 'a_position');
        this.uvAttribute = gl.getAttribLocation(program, 'a_uv');

        if (this.positionAttribute < 0 || this.uvAttribute < 0) {
            throw new Error('The lit-sprite shader is missing a required vertex attribute.');
        }

        const vertexBuffer = gl.createBuffer();
        if (!vertexBuffer) throw new Error('Unable to allocate the lit-sprite vertex buffer.');
        this.vertexBuffer = vertexBuffer;

        const createdTextures = [gl.createTexture(), gl.createTexture(), gl.createTexture()];
        if (createdTextures.some((texture) => texture === null)) {
            throw new Error('Unable to allocate the lit-sprite texture set.');
        }
        this.textures = createdTextures as [WebGLTexture, WebGLTexture, WebGLTexture];

        this.uniforms = Object.fromEntries(
            REQUIRED_UNIFORMS.map((name) => [name, getRequiredUniform(gl, program, name)])
        ) as Record<UniformName, WebGLUniformLocation>;

        this.configureQuad();
        gl.useProgram(program);
        gl.uniform1i(this.uniforms.u_baseColor, 0);
        gl.uniform1i(this.uniforms.u_normalMap, 1);
        gl.uniform1i(this.uniforms.u_roughnessMap, 2);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    /** Load base.png plus matching base_normal.png and base_roughness.png files. */
    async loadMaterial(
        baseColorUrl: string,
        options: LitSpriteMaterialOptions = {}
    ): Promise<void> {
        const urls = getLitSpriteTextureUrls(baseColorUrl, options);
        const [baseColor, normal, roughness] = await Promise.all([
            loadImage(urls.baseColorUrl),
            loadImage(urls.normalUrl),
            loadImage(urls.roughnessUrl)
        ]);

        this.setMaterialImages(baseColor, normal, roughness, options);
    }

    /** Supply already-loaded image or canvas textures for this lit sprite. */
    setMaterialImages(
        baseColor: LitSpriteImageSource,
        normalMap: LitSpriteImageSource,
        roughnessMap: LitSpriteImageSource,
        options: LitSpriteMaterialOptions = {}
    ): void {
        const { width, height } = getSourceSize(baseColor);
        if (width < 1 || height < 1) {
            throw new RangeError('The base sprite must have non-zero dimensions.');
        }

        const sources = [
            normalizeTextureSource(baseColor, width, height),
            normalizeTextureSource(normalMap, width, height),
            normalizeTextureSource(roughnessMap, width, height)
        ];

        const gl = this.gl;
        sources.forEach((source, index) => {
            const texture = this.textures[index];
            if (!texture) return;

            gl.activeTexture(gl.TEXTURE0 + index);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
            gl.texImage2D(
                gl.TEXTURE_2D,
                0,
                gl.RGBA,
                gl.RGBA,
                gl.UNSIGNED_BYTE,
                source
            );
        });

        this.textureWidth = width;
        this.textureHeight = height;
        this.invertRoughness = options.roughnessMapKind === 'smoothness';
        this.normalYSign = options.normalYConvention === 'directx' ? 1 : -1;
        this.materialReady = true;
    }

    /** Render one mapped sprite with a movable point light. */
    render(
        light: PointLight2D,
        settings: LitSpriteLightingSettings = {}
    ): void {
        if (!this.materialReady) {
            throw new Error('Load a base, normal and roughness texture before rendering.');
        }
        if (
            !Number.isFinite(light.x) ||
            !Number.isFinite(light.y) ||
            !Number.isFinite(light.height) ||
            !Number.isFinite(light.radius) ||
            !Number.isFinite(light.intensity) ||
            light.radius <= 0
        ) {
            throw new RangeError('The 2D point light must contain finite values and a positive radius.');
        }

        const gl = this.gl;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.clearColor(0.035, 0.055, 0.075, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.program);

        this.textures.forEach((texture, index) => {
            gl.activeTexture(gl.TEXTURE0 + index);
            gl.bindTexture(gl.TEXTURE_2D, texture);
        });

        gl.uniform2f(this.uniforms.u_textureSize, this.textureWidth, this.textureHeight);
        gl.uniform2f(this.uniforms.u_lightPosition, light.x, light.y);
        gl.uniform1f(this.uniforms.u_lightHeight, Math.max(0, light.height));
        gl.uniform1f(this.uniforms.u_lightRadius, light.radius);
        gl.uniform1f(this.uniforms.u_lightIntensity, Math.max(0, light.intensity));
        gl.uniform3f(
            this.uniforms.u_lightColor,
            clamp01(light.color[0]),
            clamp01(light.color[1]),
            clamp01(light.color[2])
        );
        gl.uniform1f(this.uniforms.u_ambient, clamp01(settings.ambient ?? 0.2));
        gl.uniform1f(this.uniforms.u_diffuseStrength, Math.max(0, settings.diffuseStrength ?? 1));
        gl.uniform1f(this.uniforms.u_specularStrength, Math.max(0, settings.specularStrength ?? 1.35));
        gl.uniform1f(this.uniforms.u_invertRoughness, this.invertRoughness ? 1 : 0);
        gl.uniform1f(this.uniforms.u_normalYSign, this.normalYSign);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.enableVertexAttribArray(this.positionAttribute);
        gl.enableVertexAttribArray(this.uvAttribute);
        gl.vertexAttribPointer(this.positionAttribute, 2, gl.FLOAT, false, 16, 0);
        gl.vertexAttribPointer(this.uvAttribute, 2, gl.FLOAT, false, 16, 8);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    dispose(): void {
        const gl = this.gl;
        this.textures.forEach((texture) => gl.deleteTexture(texture));
        gl.deleteBuffer(this.vertexBuffer);
        gl.deleteProgram(this.program);
    }

    private configureQuad(): void {
        const halfHeight = 0.7;
        const halfWidth = halfHeight * this.canvas.height / this.canvas.width;
        const vertices = new Float32Array([
            -halfWidth, halfHeight, 0, 0,
            -halfWidth, -halfHeight, 0, 1,
            halfWidth, halfHeight, 1, 0,
            halfWidth, -halfHeight, 1, 1
        ]);

        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.vertexBuffer);
        this.gl.bufferData(this.gl.ARRAY_BUFFER, vertices, this.gl.STATIC_DRAW);
    }
}

function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
}
