import { BitSequence, inRange, manchester_advance, ManchesterEvent, ManchesterState, SubGHzDecoder } from "../common/index.js";

const not = (w: bigint): bigint => {
    const MAX_UINT64 = (1n << 64n) - 1n;
    return MAX_UINT64 - (w & MAX_UINT64);
}

const CRC_MATRIX = [0xDA, 0xB5, 0x55, 0x6A, 0xAA, 0xAA, 0xAA, 0xD5, 0xB6, 0x6C, 0xCC, 0xD9, 0x99, 0x99, 0x99, 0xB3,
    0x71, 0xE3, 0xC3, 0xC7, 0x87, 0x87, 0x87, 0x8F, 0x0F, 0xE0, 0x3F, 0xC0, 0x7F, 0x80, 0x7F, 0x80,
    0x00, 0x1F, 0xFF, 0xC0, 0x00, 0x7F, 0xFF, 0x80, 0x00, 0x00, 0x00, 0x3F, 0xFF, 0xFF, 0xFF, 0x80,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x7F, 0x23, 0x12, 0x94, 0x84, 0x35, 0xF4, 0x55, 0x84];

const popcount8 = (x: number): number => {
    let count = 0;
    let value = x & 0xFF;
    while (value) {
        count += value & 1;
        value >>= 1;
    }
    return count;
}

const calculateCrc = (buf: Uint8Array): number => {
    let crc = 0;
  
    for (let row = 0; row < 8; row++) {
        let xorSum = 0;
        for (let col = 0; col < 8; col++) {
            xorSum ^= CRC_MATRIX[row * 8 + col] & buf[col + 1];
        }
        const parity = popcount8(xorSum) & 1;
        if (parity) {
            crc |= (1 << row);
        }
    }
  
    return crc & 0xFF;
}

const verify_crc = (key1: bigint, key2: number): boolean => {
    const buf = new Uint8Array(16);

    for (let i = 0; i < 8; i++) buf[i] = Number((key1 >> BigInt(56 - i * 8)) & BigInt(0xFF));

    buf[8] = (key2 >> 8) & 0xFF;

    const calculatedCrc = calculateCrc(buf);
    const receivedCrc = ((key2 & 0xFF) ^ 0x80) & 0xFF;

    return calculatedCrc === receivedCrc;
}

const FORDV0_CONFIG = {
    te_short: 250,
    te_long: 500,
    te_delta: 100,
    gap_threshold: 3500,
    total_bits: 80,
    key1_bits: 64
}

enum FordV0DecoderStep {
    Reset = 0,
    Preamble,
    PreambleCheck,
    Gap,
    Data
}

enum FordV0Button {
    LOCK = 1,
    UNLOCK = 2,
    TRUNK = 4
}

export interface FordV0Packet {
    key: bigint;
    key2: number;
    decoded: {
        serial: number;
        button: FordV0Button;
        counter: number;
        crc: number;
        crcValid: boolean;
    }
}

export class FordV0Protocol extends SubGHzDecoder<FordV0Packet> {
    protected decoderState = {
        step: FordV0DecoderStep.Reset,
        te_last: 0,
        header_count: 0,
        data: BitSequence.create(),
        bit_count: 0,
        manchester_state: ManchesterState.Mid1,
        key: 0n,
        key2: 0
    }

    private addBit(instance: typeof this.decoderState, bit: boolean): void {
        if(bit) instance.data.addOne();
        else instance.data.addZero();
        instance.bit_count++;
    }

    reset() {
        this.decoderState = {
            step: FordV0DecoderStep.Reset,
            te_last: 0,
            header_count: 0,
            data: BitSequence.create(),
            bit_count: 0,
            manchester_state: ManchesterState.Mid1,
            key: 0n,
            key2: 0
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: FordV0Packet) => any): void {
        const { te_short, te_long, te_delta, gap_threshold, total_bits, key1_bits } = FORDV0_CONFIG;
        const state = this.decoderState;

        switch (state.step) {
            case FordV0DecoderStep.Reset:
                if (level && inRange(duration, te_short, te_delta)) {
                    state.data = BitSequence.create();
                    state.bit_count = 0;
                    state.step = FordV0DecoderStep.Preamble;
                    state.te_last = duration;
                    state.header_count = 0;
                    state.manchester_state = manchester_advance(state.manchester_state, ManchesterEvent.Reset).nextState;
                }
            break;
            case FordV0DecoderStep.Preamble:
                if (!level && inRange(duration, te_long, te_delta)) {
                    state.te_last = duration;
                    state.step = FordV0DecoderStep.PreambleCheck;
                }
                else state.step = FordV0DecoderStep.Reset;
            break;
            case FordV0DecoderStep.PreambleCheck:
                if (level) {
                    if (inRange(duration, te_long, te_delta)) {
                        state.header_count++;
                        state.te_last = duration;
                        state.step = FordV0DecoderStep.Preamble;
                    } 
                    else if (inRange(duration, te_short, te_delta)) state.step = FordV0DecoderStep.Gap;
                    else state.step = FordV0DecoderStep.Reset;
                }
                else state.step = FordV0DecoderStep.Reset;
            break;
            case FordV0DecoderStep.Gap:
                if (!level && Math.abs(duration - gap_threshold) < 250) {
                    this.addBit(state, true);
                    state.step = FordV0DecoderStep.Data;
                } 
                else if (!level && duration > gap_threshold + 250)
                    state.step = FordV0DecoderStep.Reset;
            break;
            case FordV0DecoderStep.Data:
                let event: ManchesterEvent | null = null;

                if (inRange(duration, te_short, te_delta)) event = level ? ManchesterEvent.ShortLow : ManchesterEvent.ShortHigh;
                else if (inRange(duration, te_long, te_delta)) event = level ? ManchesterEvent.LongLow : ManchesterEvent.LongHigh;

                if (event === null) {
                    state.step = FordV0DecoderStep.Reset;
                    break;
                }

                const result = manchester_advance(state.manchester_state, event);
                state.manchester_state = result.nextState;

                if (result.success && result.data !== undefined) {
                    this.addBit(state, result.data);

                    if (state.bit_count === key1_bits) {
                        state.key = not(state.data.toUInt64());
                        state.data = BitSequence.create();
                    }

                    if (state.bit_count === total_bits) {
                        state.key2 = Number(not(state.data.toUInt64()) & 0xFFFFn);
                        
                        onPacket({ key: state.key, key2: state.key2, decoded: this.decodeKey(state) });
                        state.step = FordV0DecoderStep.Reset;
                        state.data = BitSequence.create();
                        state.bit_count = 0;
                        state.key = 0n;
                        state.key2 = 0;
                    }
                }
                state.te_last = duration;
            break;
        }
    }

    private decodeKey(state: typeof this.decoderState) {
        const buf = new Uint8Array(13);

        for (let i = 0; i < 8; i++) buf[i] = Number((state.key >> BigInt(56 - i * 8)) & BigInt(0xFF));

        buf[8] = (state.key2 >> 8) & 0xFF;
        buf[9] = state.key2 & 0xFF;
        const tmp = buf[8];
        const bs = tmp;
        let parity = 0;
        const parityAny = tmp !== 0;
        let tmpParity = tmp;

        while (tmpParity) {
            parity ^= tmpParity & 1;
            tmpParity >>= 1;
          }
        buf[11] = parityAny ? parity : 0;
        
        const xorByte = buf[11] ? buf[7] : buf[6];
        const limit = buf[11] ? 7 : 6;

        for (let idx = 1; idx < limit; idx++) buf[idx] ^= xorByte;
        if (buf[11] === 0) buf[7] ^= xorByte;

        const origB7 = buf[7];
        buf[7] = (origB7 & 0xaa) | (buf[6] & 0x55);
        const mixed = (buf[6] & 0xaa) | (origB7 & 0x55);
        buf[6] = mixed;
        buf[12] = mixed;

        const serial = (buf[4] | (buf[3] << 8) | (buf[2] << 16) | (buf[1] << 24)) >>> 0;
        const button = (buf[5] >> 4) & 0x0F;
        const counter = ((buf[5] & 0x0F) << 16) | (buf[6] << 8) | buf[7];
        const crc = state.key2 & 0xFF;

        return { serial, button, counter, crc, crcValid: verify_crc(state.key, state.key2) }
    }
}