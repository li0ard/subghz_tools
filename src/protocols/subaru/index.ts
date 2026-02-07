import { inRange, BitSequence, SubGHzDecoder } from "../../common/index.js";
import { decode_count } from "./utils.js";

const SUBARU_CONFIG = {
    te_short: 800,
    te_long: 1600,
    te_delta: 200,
    min_count_bit_for_found: 64
}

enum SubaruDecoderStep {
    Reset = 0,
    CheckPreamble,
    FoundGap,
    FoundSync,
    SaveDuration,
    CheckDuration
}

export interface SubaruPacket {
    key: bigint;
    decoded: {
        serial: number;
        button: number;
        counter: number;
    }
}
  
export class SubaruProtocol extends SubGHzDecoder<SubaruPacket> {
    protected decoderState = {
        step: SubaruDecoderStep.Reset,
        te_last: 0,
        header_count: 0,
        bit_count: 0,
        data: BitSequence.create()
    }
  
    private addBit(instance: typeof this.decoderState, bit: boolean) {
        if (instance.bit_count < SUBARU_CONFIG.min_count_bit_for_found) {
            if(bit) instance.data.addOne();
            else instance.data.addZero();
        
            instance.bit_count++;
        }
    }

    reset() {
        this.decoderState = {
            step: SubaruDecoderStep.Reset,
            te_last: 0,
            header_count: 0,
            bit_count: 0,
            data: BitSequence.create()
        }
    }
  
    feed(level: boolean, duration: number, onPacket: (packet: SubaruPacket) => any) {
        const { te_short, te_long, te_delta, min_count_bit_for_found } = SUBARU_CONFIG;
        const state = this.decoderState;

        switch (state.step) {
            case SubaruDecoderStep.Reset:
                if (level && inRange(te_long, duration, te_delta)) {
                    state.step = SubaruDecoderStep.CheckPreamble;
                    state.te_last = duration;
                    state.header_count = 1;
                }
            break;

            case SubaruDecoderStep.CheckPreamble:
                if (!level) {
                    if (inRange(te_long, duration, te_delta)) state.header_count++;
                    else if (duration > 2000 && duration < 3500) {
                        if (state.header_count > 20) state.step = SubaruDecoderStep.FoundGap;
                        else state.step = SubaruDecoderStep.Reset;
                    }
                    else state.step = SubaruDecoderStep.Reset;
                } else {
                    if (inRange(te_long, duration, te_delta)) {
                        state.te_last = duration;
                        state.header_count++;
                    }
                    else state.step = SubaruDecoderStep.Reset;
                }
            break;

            case SubaruDecoderStep.FoundGap:
                if (level && duration > 2000 && duration < 3500) state.step = SubaruDecoderStep.FoundSync;
                else state.step = SubaruDecoderStep.Reset;
            break;

            case SubaruDecoderStep.FoundSync:
                if (!level && inRange(te_long, duration, te_delta)) {
                    state.step = SubaruDecoderStep.SaveDuration;
                    state.bit_count = 0;
                    state.data = BitSequence.create();
                } 
                else state.step = SubaruDecoderStep.Reset;
            break;

            case SubaruDecoderStep.SaveDuration:
                if (level) {
                    if (inRange(te_short, duration, te_delta)) {
                        this.addBit(state, true);
                        state.te_last = duration;
                        state.step = SubaruDecoderStep.CheckDuration;
                    } 
                    else if (inRange(te_long, duration, te_delta)) {
                        this.addBit(state, false);
                        state.te_last = duration;
                        state.step = SubaruDecoderStep.CheckDuration;
                    } 
                    else if (duration > 3000) {
                        if (state.bit_count >= min_count_bit_for_found)
                            onPacket({ key: state.data.toUInt64(), decoded: this.decodeKey(state) });
                        state.step = SubaruDecoderStep.Reset;
                    } 
                    else state.step = SubaruDecoderStep.Reset;
                }
                else state.step = SubaruDecoderStep.Reset;
            break;

            case SubaruDecoderStep.CheckDuration:
                if (!level) {
                    if (inRange(te_short, duration, te_delta) || inRange(te_long, duration, te_delta)) state.step = SubaruDecoderStep.SaveDuration;
                    else if (duration > 3000) {
                        if (state.bit_count >= min_count_bit_for_found)
                            onPacket({ key: state.data.toUInt64(), decoded: this.decodeKey(state) });
                        state.step = SubaruDecoderStep.Reset;
                    }
                    else state.step = SubaruDecoderStep.Reset;
                } 
                else state.step = SubaruDecoderStep.Reset;
            break;
        }
    }

    private decodeKey(state: typeof this.decoderState) {
        const key = state.data.toBytes();
        const button = key[0] & 0x0f;
        const serial = ((key[1] << 16) | (key[2] << 8) | key[3]) >>> 0;
        const counter = decode_count(key.subarray(4), key.subarray(1,4));

        return { button, serial, counter }
    }
}