import { BitSequence, inRange, manchester_advance, ManchesterEvent, ManchesterState, SubGHzDecoder } from "../common/index.js";
import { KiaV5Impl } from "./kia_stuff.js";

const KIAV5_CONFIG = {
    te_short: 400,
    te_long: 800,
    te_delta: 150,
    min_count_bit_for_found: 64,
    max_bits: 67
}

enum KiaV5DecoderStep {
    Reset = 0,
    CheckPreamble,
    Data
}

export interface KiaV5Packet {
    key: bigint;
    bitCount: number;
    crc?: number;
    decoded: {
        serial: number;
        button: number;
        counter: number;
    }
}

export class KiaV5Protocol extends SubGHzDecoder<KiaV5Packet> {
    protected decoderState = {
        step: KiaV5DecoderStep.Reset,
        header_count: 0,
        bit_count: 0,
        data: BitSequence.create(),
        te_last: 0,
        manchester_state: ManchesterState.Mid1
    }

    private addBit(instance: typeof this.decoderState, bit: boolean) {
        if(bit) instance.data.addOne();
        else instance.data.addZero();
        instance.bit_count++;
    }

    reset() {
        this.decoderState = {
            step: KiaV5DecoderStep.Reset,
            te_last: 0,
            header_count: 0,
            bit_count: 0,
            data: BitSequence.create(),
            manchester_state: ManchesterState.Mid1
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: KiaV5Packet) => any) {
        const { te_short, te_long, te_delta, min_count_bit_for_found, max_bits } = KIAV5_CONFIG;
        const state = this.decoderState;

        switch (state.step) {
            case KiaV5DecoderStep.Reset:
                if (level && inRange(duration, te_short, te_delta)) {
                    state.step = KiaV5DecoderStep.CheckPreamble;
                    state.te_last = duration;
                    state.header_count = 1;
                    state.bit_count = 0;
                    state.data = BitSequence.create()
                    state.manchester_state = manchester_advance(state.manchester_state, ManchesterEvent.Reset).nextState;
                }
            break;

            case KiaV5DecoderStep.CheckPreamble:
                if (level) {
                    if (inRange(duration, te_long, te_delta)) {
                        if (state.header_count > 40) {
                            state.step = KiaV5DecoderStep.Data;
                            state.bit_count = 0;
                            state.data = BitSequence.create();
                            state.header_count = 0;
                        }
                        else state.te_last = duration;
                    } 
                    else if (inRange(duration, te_short, te_delta)) state.te_last = duration;
                    else state.step = KiaV5DecoderStep.Reset;
                } else {
                    if (inRange(duration, te_short, te_delta) && inRange(state.te_last, te_short, te_delta)) state.header_count++;
                    else if (inRange(duration, te_long, te_delta) && inRange(state.te_last, te_short, te_delta)) state.header_count++;
                    else if (inRange(state.te_last, te_long, te_delta)) state.header_count++;
                    else state.step = KiaV5DecoderStep.Reset;
                    state.te_last = duration;
                }
            break;
    
            case KiaV5DecoderStep.Data:
                let event: ManchesterEvent | null = null;
                if (inRange(duration, te_short, te_delta)) event = level ? ManchesterEvent.ShortHigh : ManchesterEvent.ShortLow;
                else if (inRange(duration, te_long, te_delta)) event = level ? ManchesterEvent.LongHigh : ManchesterEvent.LongLow;

                if (event === null) {
                    if (state.bit_count >= min_count_bit_for_found) {
                        const key = state.data.slice(0, 64).toUInt64();
                        const decoded = KiaV5Impl.decode(state.data.slice(0, 64).toUInt64())
                        const packet: KiaV5Packet = {
                            key,
                            bitCount: state.bit_count,
                            decoded: {
                                serial: decoded.serial,
                                button: decoded.btn,
                                counter: decoded.counter
                            }
                        }
                        if (state.bit_count > 64) packet.crc = Number(state.data.slice(64).toUInt64());
                        onPacket(packet);
                    }
                    state.step = KiaV5DecoderStep.Reset;
                    break;
                }
                if (state.bit_count < max_bits) {
                    const result = manchester_advance(state.manchester_state, event);
                    if (result.success && result.data !== undefined) this.addBit(state, result.data);
                    state.manchester_state = result.nextState;
                }
                state.te_last = duration;
            break;
        }
    }
}