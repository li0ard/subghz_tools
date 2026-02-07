import { BitSequence, inRange, SubGHzDecoder } from "../../common/index.js";
import { calculate_crc } from "./utils.js";

const KIAV0_CONFIG = {
    te_short: 250,
    te_long: 500,
    te_delta: 100,
    min_count_bit_for_found: 61,
    preamble_pairs_threshold: 15
}

enum KiaV0DecoderStep {
    Reset = 0,
    CheckPreamble,
    SaveDuration,
    CheckDuration
}

export interface KiaV0Packet {
    key: bigint;
    decoded: {
        serial: number;
        button: number;
        counter: number;
        crc: number;
        validCrc: boolean;
    }
}

export class KiaV0Protocol extends SubGHzDecoder<KiaV0Packet> {
    protected decoderState = {
        step: KiaV0DecoderStep.Reset,
        te_last: 0,
        header_count: 0,
        data: BitSequence.create(),
        bit_count: 0
    }

    private addBit(instance: typeof this.decoderState, bit: boolean): void {
        if(bit) instance.data.addOne();
        else instance.data.addZero();
        instance.bit_count++;
    }

    reset() {
        this.decoderState = {
            step: KiaV0DecoderStep.Reset,
            te_last: 0,
            header_count: 0,
            data: BitSequence.create(),
            bit_count: 0
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: KiaV0Packet) => any): void {
        const { te_short, te_long, te_delta, min_count_bit_for_found, preamble_pairs_threshold } = KIAV0_CONFIG;
        const state = this.decoderState;

        switch(state.step) {
            case KiaV0DecoderStep.Reset:
                if (level && inRange(duration, te_short, te_delta)) {
                    state.step = KiaV0DecoderStep.CheckPreamble;
                    state.te_last = duration;
                    state.header_count = 0;
                }
            break;
            case KiaV0DecoderStep.CheckPreamble:
                if (level) {
                    if (inRange(duration, te_short, te_delta) || inRange(duration, te_long, te_delta)) state.te_last = duration;
                    else state.step = KiaV0DecoderStep.Reset;
                } else {
                    if (inRange(duration, te_short, te_delta) && inRange(state.te_last, te_short, te_delta)) state.header_count++;
                    else if (inRange(duration, te_long, te_delta) && inRange(state.te_last, te_long, te_delta)) {
                        if (state.header_count > preamble_pairs_threshold) {
                            state.step = KiaV0DecoderStep.SaveDuration;
                            state.data = BitSequence.create();
                            state.bit_count = 1;
                            this.addBit(state, true);
                        }
                        else state.step = KiaV0DecoderStep.Reset;
                    }
                    else state.step = KiaV0DecoderStep.Reset;
                }
            break;
            case KiaV0DecoderStep.SaveDuration:
                if (level) {
                    if (duration >= te_long + te_delta * 2) {
                        state.step = KiaV0DecoderStep.Reset;
                        
                        if (state.bit_count === min_count_bit_for_found) {
                            const key = state.data.toUInt64();
                            const serial = Number((key >> 12n) & 0x0FFFFFFFn);
                            const button = Number((key >> 8n) & 0x0fn);
                            const counter = Number((key >> 40n) & 0xffffn);
                            const crc = Number(key & 0xFFn)

                            onPacket({
                                key,
                                decoded: {
                                    serial, button, counter, crc,
                                    validCrc: crc == calculate_crc(key)
                                }
                            });
                        }

                        state.data = BitSequence.create();
                        state.bit_count = 0;
                        break;
                    }

                    state.te_last = duration;
                    state.step = KiaV0DecoderStep.CheckDuration;
                }
                else state.step = KiaV0DecoderStep.Reset;
            break;
            case KiaV0DecoderStep.CheckDuration:
                if (!level) {
                    if (inRange(state.te_last, te_short, te_delta) && inRange(duration, te_short, te_delta)) {
                        this.addBit(state, false);
                        state.step = KiaV0DecoderStep.SaveDuration;
                    } 
                    else if (inRange(state.te_last, te_long, te_delta) && inRange(duration, te_long, te_delta)) {
                        this.addBit(state, true);
                        state.step = KiaV0DecoderStep.SaveDuration;
                    }
                    else state.step = KiaV0DecoderStep.Reset;
                }
                else state.step = KiaV0DecoderStep.Reset;
            break;
        }
    }
}