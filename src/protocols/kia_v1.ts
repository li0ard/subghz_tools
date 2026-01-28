import { BitSequence, inRange, manchester_advance, ManchesterEvent, ManchesterState, SubGHzDecoder } from "../common/index.js"
import { v1_crc } from "./kia_stuff.js";

const KIAV1_CONFIG = {
    te_short: 800,
    te_long: 1600,
    te_delta: 200,
    min_count_bit_for_found: 57
}

enum KiaV1DecoderStep {
    Reset = 0,
    CheckPreamble,
    Data
}

export enum KiaV1Button {
    CLOSE = 1,
    OPEN,
    TRUNK
}

export interface KiaV1Packet {
    key: bigint;
    bitCount: number;
    decoded: {
        serial: number;
        counter: number;
        button: number;
        crc: number;
        crcValid: boolean;
    }
}

export class KiaV1Protocol extends SubGHzDecoder<KiaV1Packet> {
    protected decoderState = {
        step: KiaV1DecoderStep.Reset,
        header_count: 0,
        te_last: 0,
        data: BitSequence.create(),
        bit_count: 0,
        manchester_state: ManchesterState.Mid1
    }

    private addBit(instance: typeof this.decoderState, bit: boolean): void {
        if(bit) instance.data.addOne();
        else instance.data.addZero();
        instance.bit_count++;
    }

    reset() {
        this.decoderState = {
            step: KiaV1DecoderStep.Reset,
            header_count: 0,
            te_last: 0,
            data: BitSequence.create(),
            bit_count: 0,
            manchester_state: ManchesterState.Mid1
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: KiaV1Packet) => any) {
        const { te_short, te_long, te_delta, min_count_bit_for_found } = KIAV1_CONFIG;
        const state = this.decoderState;
        
        switch (state.step) {
            case KiaV1DecoderStep.Reset:
                if (level && inRange(duration, te_long, te_delta)) {
                    state.step = KiaV1DecoderStep.CheckPreamble;
                    state.te_last = duration;
                    state.header_count = 0;
                    state.data = BitSequence.create(),
                    state.bit_count = 0;
                    state.manchester_state = manchester_advance(state.manchester_state, ManchesterEvent.Reset).nextState;
                }
            break;
            case KiaV1DecoderStep.CheckPreamble:
                if (!level) {
                    if (inRange(duration, te_long, te_delta) && inRange(state.te_last, te_long, te_delta)) {
                        state.header_count++;
                        state.te_last = duration;
                    }
                    else state.step = KiaV1DecoderStep.Reset;
                }
                else state.te_last = duration;

                if (state.header_count > 70) {
                    if (!level && inRange(duration, te_short, te_delta) && inRange(state.te_last, te_long, te_delta)) {
                        this.addBit(state, true);
                        state.header_count = 0;
                        state.step = KiaV1DecoderStep.Data;
                    }
                }
            break;
            case KiaV1DecoderStep.Data:
                let event: ManchesterEvent | null = null;

                if (inRange(duration, te_short, te_delta)) event = level ? ManchesterEvent.ShortLow : ManchesterEvent.ShortHigh;
                else if (inRange(duration, te_long, te_delta)) event = level ? ManchesterEvent.LongLow : ManchesterEvent.LongHigh;

                if (event === null) {
                    state.step = KiaV1DecoderStep.Reset;
                    break;
                }

                const result = manchester_advance(state.manchester_state, event);
                state.manchester_state = result.nextState;

                if (result.success && result.data !== undefined) this.addBit(state, result.data);

                if (state.bit_count === min_count_bit_for_found) {

                    const key = state.data.slice(0, 56).toUInt64();
                    const serial = Number(key >> 24n);
                    const button = Number((key >> 16n) & 0xFFn);
                    const counter = Number(((key >> 4n) & 0xFn) << 8n | ((key >> 8n) & 0xFFn));
                    
                    const cnt_high = (counter >> 8) & 0xF;
                    const crc = Number(key & 0xFn);

                    const char_data = new Uint8Array(7);
                    char_data[0] = (serial >> 24) & 0xFF;
                    char_data[1] = (serial >> 16) & 0xFF;
                    char_data[2] = (serial >> 8) & 0xFF;
                    char_data[3] = serial & 0xFF;
                    char_data[4] = button;
                    char_data[5] = counter & 0xFF;

                    let calculatedCrc;
                    if(cnt_high == 0) {
                        const offset = (counter >= 0x098) ? button : 1;
                        calculatedCrc = v1_crc(char_data, 6, offset);
                    } else if(cnt_high >= 0x6) {
                        char_data[6] = cnt_high;
                        calculatedCrc = v1_crc(char_data, 7, 1);
                    }
                    else calculatedCrc = v1_crc(char_data, 6, 1);
                    calculatedCrc = cnt_high << 4 | calculatedCrc

                    onPacket({
                        key: key,
                        bitCount: state.bit_count,
                        decoded: {
                            serial, button, counter, crc,
                            crcValid: calculatedCrc == crc
                        }
                    });
          
                    state.step = KiaV1DecoderStep.Reset;
                    state.data = BitSequence.create();
                    state.bit_count = 0;
                }
            break;
        }
    }
}