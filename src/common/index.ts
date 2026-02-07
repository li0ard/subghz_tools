import type { Signal } from "./types.js";

export class BitSequence {
    private bits: boolean[] = [];

    addOne(): this {
        this.bits.push(true);
        return this;
    }
    addZero(): this {
        this.bits.push(false);
        return this;
    }

    get length(): number { return this.bits.length; }

    static create(): BitSequence { return new BitSequence(); }

    slice(from?: number, to?: number): BitSequence {
        const sliced = this.bits.slice(from, to);
        const output = new BitSequence();
        for(const i of sliced) {
            if (i) output.addOne();
            else output.addZero();
        }

        return output;
    }

    shr(n: number): BitSequence {
        if (n <= 0) return this.slice();
        if (n >= this.bits.length) {
            const result = new BitSequence();
            for (let i = 0; i < this.bits.length; i++) result.addZero();
            return result;
        }

        const result = new BitSequence();
        for (let i = 0; i < n; i++) result.addZero();
        
        const keepCount = this.bits.length - n;
        for (let i = 0; i < keepCount; i++) {
            if (this.bits[i]) result.addOne();
            else result.addZero();
        }

        return result;
    }

    toBytes(): Uint8Array {
        const byteLength = Math.ceil(this.length / 8);
        const output = new Uint8Array(byteLength);
        
        for (let i = 0; i < this.bits.length; i++) {
            const byteIndex = Math.floor(i / 8);
            const bitPosition = i % 8;
            if (this.bits[i]) output[byteIndex] |= (1 << (7 - bitPosition));
        }
        return output;
    }
    toString(): string { return this.bits.map(bit => bit ? "1" : "0").join(""); }
    toUInt64(): bigint {
        //if (this.bits.length > 64) throw new Error("Bit sequence exceeds 64 bits, cannot convert to UInt64");

        return this.bits.reduce((acc, bit) => (acc << 1n) | (bit ? 1n : 0n), 0n);
    }
}

export const parseToDurationsArray = (data: string): Signal[] => {
    const rawDataHeader = "RAW_Data:", lines = data.split("\n");

    return lines.flatMap(line => {
        if (!line.startsWith(rawDataHeader)) return [];

        const dataPart = line.substring(rawDataHeader.length).trim();
        if (!dataPart) return [];

        return dataPart.split(/\s+/).filter(part => part.length > 0).map(part => {
            const num = parseInt(part, 10);
            if (isNaN(num)) throw new Error(`Invalid number format in line: "${line}" at part "${part}"`);
            return num;
        });
    }).map(dur => ({ level: dur > 0, duration: Math.abs(dur) }));
}

export const inRange = (target: number, value: number, tolerance: number): boolean => Math.abs(target - value) <= tolerance;

export * from "./manchester.js";
export * from "./types.js";