import { inRange, SubGHzDecoder } from "../common/index.js";

const PRINCETON_CONFIG = {
    te_short: 390,
    te_long: 1170,
    te_delta: 300,
    preamble_multiplier: 36,
    min_bits: 24,
    guard_time_min: 15,
    guard_time_max: 72,
    guard_time_default: 30
}

enum PrincetonDecoderStep {
    Reset = 0,
    SaveDuration,
    CheckDuration
}

export interface PrincetonPacket {
    key: bigint;
    te: number;
    gt: number;
}

export class PrincetonProtocol extends SubGHzDecoder<PrincetonPacket> {
    protected decoderState = {
        step: PrincetonDecoderStep.Reset,
        decoded_data: 0n,
        bit_count: 0,
        te_accumulator: 0,
        last_key: 0n,
        te_last: 0
    }

    private addBit(instance: typeof this.decoderState, bit: boolean) {
        instance.decoded_data = (instance.decoded_data << 1n) | BigInt(bit ? 1 : 0);
        instance.bit_count++;
    }

    reset() {
        this.decoderState = {
            step: PrincetonDecoderStep.Reset,
            decoded_data: 0n,
            bit_count: 0,
            te_accumulator: 0,
            last_key: 0n,
            te_last: 0
        };
    }

    feed(level: boolean, duration: number, onPacket: (packet: PrincetonPacket) => any): void {
        const { te_short, te_long, te_delta, preamble_multiplier, min_bits, guard_time_min, guard_time_max, guard_time_default } = PRINCETON_CONFIG;
        const state = this.decoderState;

        switch(state.step) {
            case PrincetonDecoderStep.Reset:
                if (!level && inRange(duration, te_short * preamble_multiplier, te_delta * preamble_multiplier)) {
                    state.step = PrincetonDecoderStep.SaveDuration;
                    state.decoded_data = 0n;
                    state.bit_count = 0;
                    state.te_accumulator = 0;
                }
            break;
            case PrincetonDecoderStep.SaveDuration:
                if (level) {
                    state.te_last = duration;
                    state.te_accumulator += duration;
                    state.step = PrincetonDecoderStep.CheckDuration;
                }
            break;
            case PrincetonDecoderStep.CheckDuration:
                if (!level) {
                    if (duration >= te_long * 2) {
                        if (state.bit_count >= min_bits) {
                            if (state.last_key !== 0n && state.last_key === state.decoded_data) {
                                const te = Math.round(state.te_accumulator / (state.bit_count * 4 + 1));
                                let gt = Math.round(duration / te);
                                if (gt < guard_time_min || gt > guard_time_max) gt = guard_time_default;
                                const packet: PrincetonPacket = { key: state.decoded_data, te, gt };
                                onPacket(packet);
                            }

                            state.last_key = state.decoded_data;
                        }

                        state.step = PrincetonDecoderStep.SaveDuration;
                        state.decoded_data = 0n;
                        state.bit_count = 0;
                        state.te_accumulator = 0;
                        break;
                    }

                    state.te_accumulator += duration;

                    let bitDecoded = false;
                    if (inRange(state.te_last, te_short, te_delta) && inRange(duration, te_long, te_delta * 3)) {
                        this.addBit(state, false);
                        bitDecoded = true;
                    } else if (inRange(state.te_last, te_long, te_delta * 3) && inRange(duration, te_short, te_delta)) {
                        this.addBit(state, true);
                        bitDecoded = true;
                    }

                    if (bitDecoded) state.step = PrincetonDecoderStep.SaveDuration;
                    else state.step = PrincetonDecoderStep.Reset;
                }
                else state.step = PrincetonDecoderStep.Reset;
            break;
        }
    }
}