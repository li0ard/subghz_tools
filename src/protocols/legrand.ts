import { inRange, SubGHzDecoder } from "../common/index.js";

const LEGRAND_CONFIG = {
    te_short: 375,
    te_long: 1125,
    te_delta: 150,
    sync_multiplier: 16,
    min_count_bit_for_found: 18
}

enum LegrandDecoderStep {
    Reset = 0,
    FirstBit,
    SaveDuration,
    CheckDuration
}

export interface LegrandPacket {
    key: number;
    te: number;
}

export class LegrandProtocol extends SubGHzDecoder<LegrandPacket> {
    protected decoderState = {
        step: LegrandDecoderStep.Reset,
        decoded_data: 0,
        bit_count: 0,
        te_accumulator: 0,
        last_key: 0,
        te_last: 0
    }

    private addBit(instance: typeof this.decoderState, bit: boolean) {
        instance.decoded_data = (instance.decoded_data << 1) | (bit ? 1 : 0);
        instance.bit_count++;
    }

    reset() {
        this.decoderState = {
            step: LegrandDecoderStep.Reset,
            decoded_data: 0,
            bit_count: 0,
            te_accumulator: 0,
            last_key: 0,
            te_last: 0
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: LegrandPacket) => any) {
        const { te_short, te_long, te_delta, sync_multiplier, min_count_bit_for_found } = LEGRAND_CONFIG;
        const state = this.decoderState;

        switch (state.step) {
            case LegrandDecoderStep.Reset:
                if (!level && inRange(duration, te_short * sync_multiplier, te_delta * sync_multiplier)) {
                    state.step = LegrandDecoderStep.FirstBit;
                    state.decoded_data = 0;
                    state.bit_count = 0;
                    state.te_accumulator = 0;
                }
            break;
            case LegrandDecoderStep.FirstBit:
                if (level) {
                    if (inRange(duration, te_short, te_delta)) {
                        this.addBit(state, false);
                        state.te_accumulator += duration * 4;
                        state.step = LegrandDecoderStep.SaveDuration;
                    } 
                    else if (inRange(duration, te_long, te_delta * 3)) {
                        this.addBit(state, true);
                        state.te_accumulator += (duration / 3) * 4;
                        state.step = LegrandDecoderStep.SaveDuration;
                    }
                    else state.step = LegrandDecoderStep.Reset;
                }
                else state.step = LegrandDecoderStep.Reset;
            break;
            case LegrandDecoderStep.SaveDuration:
                if (!level) {
                    state.te_last = duration;
                    state.te_accumulator += duration;
                    state.step = LegrandDecoderStep.CheckDuration;
                }
                else state.step = LegrandDecoderStep.Reset;
            break;
            case LegrandDecoderStep.CheckDuration:
                if (level) {
                    let bitDecoded = false;
          
                    if (inRange(state.te_last, te_long, te_delta * 3) && inRange(duration, te_short, te_delta)) {
                        this.addBit(state, false);
                        bitDecoded = true;
                    } 
                    else if (inRange(state.te_last, te_short, te_delta) && inRange(duration, te_long, te_delta * 3)) {
                        this.addBit(state, true);
                        bitDecoded = true;
                    }
          
                    if (bitDecoded) {
                        state.te_accumulator += duration;
          
                        if (state.bit_count >= min_count_bit_for_found) {
                            if (state.last_key !== 0 && state.last_key === state.decoded_data) {
                                const te = Math.round(state.te_accumulator / (state.bit_count * 4));
                                const packet: LegrandPacket = { key: state.decoded_data & 0x3FFFF, te };
                                onPacket(packet);
                            }
          
                            state.last_key = state.decoded_data;
                            state.step = LegrandDecoderStep.Reset;
                        }
                        else state.step = LegrandDecoderStep.SaveDuration;
                    }
                    else state.step = LegrandDecoderStep.Reset;
                }
                else state.step = LegrandDecoderStep.Reset;
            break;
        }
    }
}