export interface Config {
    te_short: number;
    te_long: number;
    te_delta: number;
    min_count_bit_for_found: number;
}

export interface Signal {
    level: boolean;
    duration: number;
}

export abstract class SubGHzDecoder<T = any> {
    protected abstract decoderState: { step: number, te_last: number, bit_count: number; };
    abstract reset(): void;
    abstract feed(level: boolean, duration: number, onPacket: (packet: T) => any): void;

    decode(signals: Signal[]): T[] {
        const packets: T[] = [];
        this.reset();
  
        for (const { level, duration } of signals) this.feed(level, duration, packet => packets.push(packet));
  
        return packets;
    }
}