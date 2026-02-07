import { inRange, manchester_advance, ManchesterEvent, ManchesterState, SubGHzDecoder } from "../../common";

const FIATV0_CONFIG = {
    te_short: 200,
    te_long: 400,
    te_delta: 100,
    gap_threshold: 800,
    min_preamble_pairs: 150,
    key_bits: 64
}

enum FiatV0DecoderStep {
    Reset = 0,
    Preamble,
    Data
}

export interface FiatV0Packet {
    key: bigint;
    decoded: {
        serial: number;
        counter: number;
    }
}

export class FiatV0Protocol extends SubGHzDecoder<FiatV0Packet> {
    protected decoderState = {
        step: FiatV0DecoderStep.Reset,
        preamble_count: 0,
        data_low: 0,
        data_high: 0,
        bit_count: 0,
        te_last: 0,
        manchester_state: ManchesterState.Mid1,
    }

    reset() {
        this.decoderState = {
            step: FiatV0DecoderStep.Reset,
            preamble_count: 0,
            data_low: 0,
            data_high: 0,
            bit_count: 0,
            te_last: 0,
            manchester_state: ManchesterState.Mid1,
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: FiatV0Packet) => any) {
        const { te_short, te_long, te_delta, gap_threshold, min_preamble_pairs, key_bits } = FIATV0_CONFIG;
        const state = this.decoderState;

        switch(state.step) {
            case FiatV0DecoderStep.Reset:
                if (level && inRange(duration, te_short, te_delta)) {
                    state.data_low = 0;
                    state.data_high = 0;
                    state.bit_count = 0;
                    state.step = FiatV0DecoderStep.Preamble;
                    state.te_last = duration;
                    state.preamble_count = 0;
                    state.manchester_state = manchester_advance(state.manchester_state, ManchesterEvent.Reset).nextState;
                }
            break;
            case FiatV0DecoderStep.Preamble:
                if (!level && inRange(duration, te_short, te_delta)) {
                    state.preamble_count++;
                    state.te_last = duration;
                }
                else if (
                    !level &&
                    state.preamble_count >= min_preamble_pairs &&
                    inRange(duration, gap_threshold, te_delta)
                ) {
                    state.step = FiatV0DecoderStep.Data;
                    state.preamble_count = 0;
                    state.data_low = 0;
                    state.data_high = 0;
                    state.bit_count = 0;
                    state.te_last = duration;
                }
                else if (duration > te_short + te_delta && !inRange(duration, gap_threshold, te_delta)) state.step = FiatV0DecoderStep.Reset;
            break;
            case FiatV0DecoderStep.Data:
                let event: ManchesterEvent | null = null;

                if (inRange(duration, te_short, te_delta)) event = level ? ManchesterEvent.ShortLow : ManchesterEvent.ShortHigh;
                else if (inRange(duration, te_long, te_delta)) event = level ? ManchesterEvent.LongLow : ManchesterEvent.LongHigh;

                if (event === null) {
                    state.step = FiatV0DecoderStep.Reset;
                    break;
                }

                const result = manchester_advance(state.manchester_state, event);
                state.manchester_state = result.nextState;

                if (result.success && result.data !== undefined) {
                    const newBit = result.data ? 1 : 0;
                    const carry = (state.data_low >> 31) & 1;

                    state.data_low = ((state.data_low << 1) | newBit) >>> 0;
                    state.data_high = ((state.data_high << 1) | carry) >>> 0;
                    state.bit_count++;

                    if (state.bit_count === key_bits) {
                        const key = (BigInt(state.data_high) << 32n) | BigInt(state.data_low);
                        onPacket({
                            key,
                            decoded: {
                                serial: state.data_low,
                                counter: state.data_high
                            }
                        });
            
                        state.step = FiatV0DecoderStep.Reset;
                        state.data_low = 0;
                        state.data_high = 0;
                        state.bit_count = 0;
                    }
                }

                state.te_last = duration;
            break;
        }
    }
}