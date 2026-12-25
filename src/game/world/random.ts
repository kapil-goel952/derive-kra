export class SeededRandom {
    private state: number;

    constructor(seed: number) {
        this.state = seed >>> 0;
    }

    next(): number {
        let value = (this.state += 0x6d2b79f5);
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    }

    int(minInclusive: number, maxInclusive: number): number {
        const min = Math.ceil(minInclusive);
        const max = Math.floor(maxInclusive);
        return min + Math.floor(this.next() * (max - min + 1));
    }

    pickWeighted<T>(items: readonly T[], getWeight: (item: T) => number): T {
        if (items.length === 0) {
            throw new Error('Cannot select from an empty weighted collection.');
        }

        const totalWeight = items.reduce(
            (total, item) => total + Math.max(0, getWeight(item)),
            0
        );

        if (totalWeight <= 0) {
            return items[0];
        }

        let roll = this.next() * totalWeight;

        for (const item of items) {
            roll -= Math.max(0, getWeight(item));
            if (roll <= 0) return item;
        }

        return items[items.length - 1];
    }
}

export function deriveSeed(seed: number, salt: number): number {
    let value = (seed ^ salt) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return (value ^ (value >>> 16)) >>> 0;
}
