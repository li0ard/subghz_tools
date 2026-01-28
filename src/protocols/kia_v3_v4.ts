import { inRange, SubGHzDecoder } from "../common/index.js";
import { KiaV3V4Impl, v3v4_crc } from "./kia_stuff.js";

const KIAV3V4_CONFIG = {
    te_short: 400,
    te_long: 800,
    te_delta: 150,
    sync_threshold_min: 1000,
    sync_threshold_max: 1500,
    min_bits_for_key: 68,
    preamble_pairs_threshold: 8
}

enum KiaV3V4DecoderStep {
    Reset = 0,
    CheckPreamble,
    CollectRawBits
}

export interface KiaV3V4Packet {
    key: bigint;
    version: number;
    bitCount: number;
    crc: number,
    crcValid: boolean,
    decoded: {
        serial: number,
        button: number,
        counter: number
    }
}

export class KiaV3V4Protocol extends SubGHzDecoder<KiaV3V4Packet> {
    protected decoderState = {
        step: KiaV3V4DecoderStep.Reset,
        header_count: 0,
        te_last: 0,
        raw_bits: new Array<number>(32).fill(0),
        bit_count: 0,
        is_v3_sync: false
    }

    private addBit(instance: typeof this.decoderState, bit: boolean): void {
        if (instance.bit_count < 256) {
            const byte_idx = Math.floor(instance.bit_count / 8);
            const bit_idx = 7 - (instance.bit_count % 8);
          
            if (bit) instance.raw_bits[byte_idx] |= (1 << bit_idx);
            else instance.raw_bits[byte_idx] &= ~(1 << bit_idx);
          
            instance.bit_count++;
        }
    }

    private processBuffer(instance: typeof this.decoderState): KiaV3V4Packet | null {
        if (instance.bit_count < KIAV3V4_CONFIG.min_bits_for_key) return null;
    
        if (instance.is_v3_sync) {
            const numBytes = Math.ceil(instance.bit_count / 8);
            for (let i = 0; i < numBytes; i++) instance.raw_bits[i] = (~instance.raw_bits[i]) & 0xFF;
        }
    
        let key = 0n;
        for (let i = 0; i < 8; i++) key = (key << 8n) | BigInt(instance.raw_bits[i]);

        const crc = (instance.raw_bits[8] >> 4) & 0x0F;
        const decoded = KiaV3V4Impl.decode(key);
        return {
            key,
            version: instance.is_v3_sync ? 1 : 0,
            bitCount: instance.bit_count,
            crc,
            crcValid: v3v4_crc(instance.raw_bits) == crc,
            decoded: {
                serial: decoded.serial,
                button: decoded.btn,
                counter: decoded.counter
            }
        };
    }

    reset() {
        this.decoderState = {
            step: KiaV3V4DecoderStep.Reset,
            te_last: 0,
            header_count: 0,
            raw_bits: new Array<number>(32).fill(0),
            bit_count: 0,
            is_v3_sync: false
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: KiaV3V4Packet) => any): void {
        const { te_short, te_long, te_delta, sync_threshold_min, sync_threshold_max, preamble_pairs_threshold } = KIAV3V4_CONFIG;
        const state = this.decoderState;

        switch (state.step) {
            case KiaV3V4DecoderStep.Reset:
                if (level && inRange(duration, te_short, te_delta)) {
                    state.step = KiaV3V4DecoderStep.CheckPreamble;
                    state.te_last = duration;
                    state.header_count = 1;
                }
            break;
            case KiaV3V4DecoderStep.CheckPreamble:
                if (level) {
                    if (inRange(duration, te_short, te_delta)) state.te_last = duration;
                    else if (duration > sync_threshold_min && duration < sync_threshold_max) {
                        if (state.header_count >= preamble_pairs_threshold) {
                            state.step = KiaV3V4DecoderStep.CollectRawBits;
                            state.bit_count = 0;
                            state.is_v3_sync = false; // V4
                            state.raw_bits.fill(0);
                        }
                        else state.step = KiaV3V4DecoderStep.Reset;
                    }
                    else state.step = KiaV3V4DecoderStep.Reset;
                } else {
                    if (duration > sync_threshold_min && duration < sync_threshold_max) {
                        if (state.header_count >= preamble_pairs_threshold) {
                            state.step = KiaV3V4DecoderStep.CollectRawBits;
                            state.bit_count = 0;
                            state.is_v3_sync = true; // V3
                            state.raw_bits.fill(0);
                        }
                        else state.step = KiaV3V4DecoderStep.Reset;
                    } 
                    else if (inRange(duration, te_short, te_delta) && inRange(state.te_last, te_short, te_delta)) state.header_count++;
                    else if (duration > 1500) state.step = KiaV3V4DecoderStep.Reset;
                }
            break;
            case KiaV3V4DecoderStep.CollectRawBits:
                if (duration > sync_threshold_min && duration < sync_threshold_max) {
                    const packet = this.processBuffer(state);
                    if (packet) onPacket(packet);
                    state.step = KiaV3V4DecoderStep.Reset;
                    break;
                }

                if (!level && duration > 1500) {
                    const packet = this.processBuffer(state);
                    if (packet) onPacket(packet);
                    state.step = KiaV3V4DecoderStep.Reset;
                    break;
                }

                if (level) {
                    if (inRange(duration, te_short, te_delta)) this.addBit(state, false);
                    else if (inRange(duration, te_long, te_delta)) this.addBit(state, true);
                }
            break;
        }
    }
}