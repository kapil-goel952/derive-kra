import { LitSpriteRenderer } from './lit-sprite-renderer.ts';
import type { PointLight2D } from './lit-sprite-renderer.ts';

const MATERIAL_SIZE = 128;
const STAGE_SPRITE_RECT = {
    x: 112,
    y: 42,
    width: 196,
    height: 196
};

function createPlaceholderMaps(): {
    base: HTMLCanvasElement;
    normal: HTMLCanvasElement;
    roughness: HTMLCanvasElement;
} {
    const base = document.createElement('canvas');
    const normal = document.createElement('canvas');
    const roughness = document.createElement('canvas');

    for (const canvas of [base, normal, roughness]) {
        canvas.width = MATERIAL_SIZE;
        canvas.height = MATERIAL_SIZE;
    }

    const baseContext = base.getContext('2d');
    const normalContext = normal.getContext('2d');
    const roughnessContext = roughness.getContext('2d');

    if (!baseContext || !normalContext || !roughnessContext) {
        throw new Error('Unable to create placeholder lighting maps.');
    }

    baseContext.clearRect(0, 0, MATERIAL_SIZE, MATERIAL_SIZE);

    const bodyGradient = baseContext.createLinearGradient(12, 12, 116, 116);
    bodyGradient.addColorStop(0, '#b6d8df');
    bodyGradient.addColorStop(0.38, '#477b91');
    bodyGradient.addColorStop(1, '#142f46');

    baseContext.beginPath();
    baseContext.roundRect(12, 12, 104, 104, 21);
    baseContext.fillStyle = bodyGradient;
    baseContext.fill();
    baseContext.lineWidth = 3;
    baseContext.strokeStyle = '#d4f1f1';
    baseContext.stroke();

    baseContext.beginPath();
    baseContext.roundRect(21, 21, 86, 86, 15);
    const insetGradient = baseContext.createLinearGradient(24, 22, 100, 104);
    insetGradient.addColorStop(0, '#78aeb9');
    insetGradient.addColorStop(0.5, '#286075');
    insetGradient.addColorStop(1, '#102b43');
    baseContext.fillStyle = insetGradient;
    baseContext.fill();
    baseContext.lineWidth = 1.5;
    baseContext.strokeStyle = 'rgba(220, 248, 245, 0.72)';
    baseContext.stroke();

    baseContext.beginPath();
    baseContext.roundRect(57, 30, 14, 68, 7);
    baseContext.fillStyle = 'rgba(9, 25, 41, 0.42)';
    baseContext.fill();

    baseContext.beginPath();
    baseContext.moveTo(31, 63);
    baseContext.lineTo(97, 63);
    baseContext.strokeStyle = 'rgba(228, 249, 248, 0.52)';
    baseContext.lineWidth = 2;
    baseContext.stroke();

    for (const [x, y] of [[27, 27], [101, 27], [27, 101], [101, 101]]) {
        baseContext.beginPath();
        baseContext.arc(x, y, 3.2, 0, Math.PI * 2);
        baseContext.fillStyle = '#d5e3df';
        baseContext.fill();
        baseContext.beginPath();
        baseContext.arc(x, y, 1.2, 0, Math.PI * 2);
        baseContext.fillStyle = '#344a56';
        baseContext.fill();
    }

    const basePixels = baseContext.getImageData(0, 0, MATERIAL_SIZE, MATERIAL_SIZE).data;
    const normalImage = normalContext.createImageData(MATERIAL_SIZE, MATERIAL_SIZE);
    const roughnessImage = roughnessContext.createImageData(MATERIAL_SIZE, MATERIAL_SIZE);

    for (let y = 0; y < MATERIAL_SIZE; y += 1) {
        for (let x = 0; x < MATERIAL_SIZE; x += 1) {
            const pixel = y * MATERIAL_SIZE + x;
            const offset = pixel * 4;
            const dx = (x - 63.5) / 48;
            const dy = (y - 63.5) / 48;
            const radial = Math.min(1, Math.sqrt(dx * dx + dy * dy));
            const nx = dx * 0.66;
            const nyScreen = dy * 0.66;
            const nz = Math.sqrt(Math.max(0.12, 1 - nx * nx - nyScreen * nyScreen));

            // OpenGL tangent-space normals use +Y upwards, opposite to canvas pixels.
            normalImage.data[offset] = Math.round((nx * 0.5 + 0.5) * 255);
            normalImage.data[offset + 1] = Math.round((-nyScreen * 0.5 + 0.5) * 255);
            normalImage.data[offset + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            normalImage.data[offset + 3] = 255;

            const isOpaque = (basePixels[offset + 3] ?? 0) > 0;
            const brushedStripe = x >= 59 && x <= 68 && y >= 31 && y <= 97;
            const roughValue = isOpaque
                ? Math.min(0.88, 0.16 + radial * 0.34 + (radial > 0.86 ? 0.22 : 0) + (brushedStripe ? 0.2 : 0))
                : 0.72;
            const encodedRoughness = Math.round(roughValue * 255);

            roughnessImage.data[offset] = encodedRoughness;
            roughnessImage.data[offset + 1] = encodedRoughness;
            roughnessImage.data[offset + 2] = encodedRoughness;
            roughnessImage.data[offset + 3] = 255;
        }
    }

    normalContext.putImageData(normalImage, 0, 0);
    roughnessContext.putImageData(roughnessImage, 0, 0);

    return { base, normal, roughness };
}

export function initRoughnessLightingLab(): () => void {
    const trigger = document.querySelector<HTMLButtonElement>('#lighting-lab-toggle');
    const panel = document.querySelector<HTMLElement>('#lighting-lab');
    const closeButton = document.querySelector<HTMLButtonElement>('#lighting-lab-close');
    const stage = document.querySelector<HTMLCanvasElement>('#lighting-lab-canvas');
    const marker = document.querySelector<HTMLElement>('#lighting-lab-marker');
    const status = document.querySelector<HTMLElement>('#lighting-lab-status');

    if (!trigger || !panel || !closeButton || !stage || !marker || !status) {
        return () => undefined;
    }

    const stageCanvas = stage;
    const lightMarker = marker;
    let renderer: LitSpriteRenderer | null = null;

    try {
        renderer = new LitSpriteRenderer(stage);
        const maps = createPlaceholderMaps();
        renderer.setMaterialImages(maps.base, maps.normal, maps.roughness, {
            normalYConvention: 'opengl',
            roughnessMapKind: 'roughness'
        });
        status.textContent = 'WebGL lit sprite ready. Drag the cyan light across the material.';
    } catch (error) {
        renderer?.dispose();
        renderer = null;
        status.textContent = error instanceof Error
            ? error.message
            : 'Unable to initialize the 2D lighting preview.';
    }

    const light: PointLight2D = {
        x: 24,
        y: 22,
        height: 78,
        radius: 190,
        intensity: 1.45,
        color: [0.72, 0.91, 1]
    };

    let animationFrame = 0;
    let dragging = false;

    const updateLightFromPointer = (event: PointerEvent): void => {
        const bounds = stage.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) return;

        const canvasX = (event.clientX - bounds.left) * stage.width / bounds.width;
        const canvasY = (event.clientY - bounds.top) * stage.height / bounds.height;

        light.x = ((canvasX - STAGE_SPRITE_RECT.x) / STAGE_SPRITE_RECT.width) * MATERIAL_SIZE;
        light.y = ((canvasY - STAGE_SPRITE_RECT.y) / STAGE_SPRITE_RECT.height) * MATERIAL_SIZE;

        marker.style.left = `${canvasX / stage.width * 100}%`;
        marker.style.top = `${canvasY / stage.height * 100}%`;
    };

    const renderFrame = (): void => {
        if (panel.hidden || !renderer) {
            animationFrame = 0;
            return;
        }

        renderer.render(light, {
            ambient: 0.19,
            diffuseStrength: 0.95,
            specularStrength: 1.65
        });
        animationFrame = window.requestAnimationFrame(renderFrame);
    };

    const open = (): void => {
        panel.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        updateLightMarker();
        if (renderer && animationFrame === 0) {
            animationFrame = window.requestAnimationFrame(renderFrame);
        }
        closeButton.focus();
    };

    const close = (): void => {
        panel.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        if (animationFrame !== 0) {
            window.cancelAnimationFrame(animationFrame);
            animationFrame = 0;
        }
        trigger.focus();
    };

    function updateLightMarker(): void {
        const x = STAGE_SPRITE_RECT.x + light.x / MATERIAL_SIZE * STAGE_SPRITE_RECT.width;
        const y = STAGE_SPRITE_RECT.y + light.y / MATERIAL_SIZE * STAGE_SPRITE_RECT.height;
        lightMarker.style.left = `${x / stageCanvas.width * 100}%`;
        lightMarker.style.top = `${y / stageCanvas.height * 100}%`;
    }

    const onPointerDown = (event: PointerEvent): void => {
        dragging = true;
        stage.setPointerCapture(event.pointerId);
        updateLightFromPointer(event);
    };
    const onPointerMove = (event: PointerEvent): void => {
        if (dragging) updateLightFromPointer(event);
    };
    const stopDragging = (): void => {
        dragging = false;
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape' && !panel.hidden) close();
    };

    trigger.addEventListener('click', open);
    closeButton.addEventListener('click', close);
    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', stopDragging);
    stage.addEventListener('pointercancel', stopDragging);
    stage.addEventListener('lostpointercapture', stopDragging);
    document.addEventListener('keydown', onKeyDown);

    updateLightMarker();

    return () => {
        if (animationFrame !== 0) window.cancelAnimationFrame(animationFrame);
        renderer?.dispose();
        trigger.removeEventListener('click', open);
        closeButton.removeEventListener('click', close);
        stage.removeEventListener('pointerdown', onPointerDown);
        stage.removeEventListener('pointermove', onPointerMove);
        stage.removeEventListener('pointerup', stopDragging);
        stage.removeEventListener('pointercancel', stopDragging);
        stage.removeEventListener('lostpointercapture', stopDragging);
        document.removeEventListener('keydown', onKeyDown);
    };
}
