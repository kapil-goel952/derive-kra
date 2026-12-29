export function terrainHeightAt(x: number, z: number, amplitude: number): number {
    const broad = Math.sin(x * 0.006 + z * 0.004) *
        Math.cos(z * 0.005 - x * 0.0025);
    const rolling = Math.sin(x * 0.014 - z * 0.011) *
        Math.cos(z * 0.013 + x * 0.008);
    return (broad * 0.78 + rolling * 0.22) * amplitude;
}
