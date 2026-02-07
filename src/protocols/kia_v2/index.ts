import { BitSequence, inRange, manchester_advance, ManchesterEvent, ManchesterState, SubGHzDecoder } from "../../common/index.js";
import { v2_crc } from "./utils.js";

const KIAV2_CONFIG = {
    te_short: 500,
    te_long: 1000,
    te_delta: 150,
    min_count_bit_for_found: 53,
    preamble_threshold: 100
}

enum KiaV2DecoderStep {
    Reset = 0,
    CheckPreamble,
    CollectRawBits
}

export interface KiaV2Packet {
    key: bigint;
    decoded: {
        serial: number;
        button: number;
        counter: number;
        crc: number;
        crcValid: boolean;
    }
}

export class KiaV2Protocol extends SubGHzDecoder<KiaV2Packet> {
    protected decoderState = {
        step: KiaV2DecoderStep.Reset,
        header_count: 0,
        te_last: 0,
        data: BitSequence.create(),
        bit_count: 0,
        manchester_state: ManchesterState.Mid1,
    }

    private addBit(instance: typeof this.decoderState, bit: boolean): void {
        if(bit) instance.data.addOne();
        else instance.data.addZero();
        instance.bit_count++;
    }

    reset() {
        this.decoderState = {
            step: KiaV2DecoderStep.Reset,
            header_count: 0,
            te_last: 0,
            data: BitSequence.create(),
            bit_count: 0,
            manchester_state: ManchesterState.Mid1,
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: KiaV2Packet) => any): void {
        const { te_short, te_long, te_delta, min_count_bit_for_found, preamble_threshold } = KIAV2_CONFIG;
        const state = this.decoderState;

        switch(state.step) {
            case KiaV2DecoderStep.Reset:
                if (level && inRange(duration, te_long, te_delta)) {
                    state.step = KiaV2DecoderStep.CheckPreamble;
                    state.te_last = duration;
                    state.header_count = 0;
                    state.manchester_state = manchester_advance(state.manchester_state, ManchesterEvent.Reset).nextState;
                }
            break;
            case KiaV2DecoderStep.CheckPreamble:
                if (level) {
                    if (inRange(duration, te_long, te_delta)) {
                        state.header_count++;
                        state.te_last = duration;
                    } 
                    else if (inRange(duration, te_short, te_delta)) {
                      if (state.header_count >= preamble_threshold) {
                        state.step = KiaV2DecoderStep.CollectRawBits;
                        state.data = BitSequence.create();
                        state.header_count = 0;
                        state.bit_count = 1;
                        this.addBit(state, true);
                      }
                      else state.te_last = duration;
                    }
                    else state.step = KiaV2DecoderStep.Reset;
                } else {
                    if (inRange(duration, te_long, te_delta)) {
                        state.header_count++;
                        state.te_last = duration;
                    } 
                    else if (inRange(duration, te_short, te_delta)) state.te_last = duration;
                    else state.step = KiaV2DecoderStep.Reset;
                }
            break;
            case KiaV2DecoderStep.CollectRawBits:
                let event: ManchesterEvent | null = null;

                if (inRange(duration, te_short, te_delta)) event = level ? ManchesterEvent.ShortLow : ManchesterEvent.ShortHigh;
                else if (inRange(duration, te_long, te_delta)) event = level ? ManchesterEvent.LongLow : ManchesterEvent.LongHigh;

                if (event === null) {
                    state.step = KiaV2DecoderStep.Reset;
                    break;
                }
                
                const result = manchester_advance(state.manchester_state, event);
                state.manchester_state = result.nextState;

                if (result.success && result.data !== undefined) {
                    this.addBit(state, result.data);
          
                    if (state.bit_count === min_count_bit_for_found) {
                        const key = state.data.toUInt64();
                        const serial = Number((key >> 20n) & 0xFFFFFFFFn);
                        const button = Number((key >> 16n) & 0x0Fn)
                        const raw_count = ((key >> 4n) & 0xFFFn);
                        const counter = Number(((raw_count >> 4n) | (raw_count << 8n)) & 0xFFFn)
                        const crc = Number(key & 0x0fn);
          
                        onPacket({
                            key,
                            decoded: {
                                serial, button, counter, crc,
                                crcValid: v2_crc(key) == crc
                            }
                        });
          
                        state.step = KiaV2DecoderStep.Reset;
                        state.data = BitSequence.create();
                        state.bit_count = 0;
                        state.header_count = 0;
                    }
                }
            break;
        }
    }
}