import { inRange, BitSequence, SubGHzDecoder } from "../common/index.js";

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

const decode_count = (encrypted: Uint8Array, serial: Uint8Array): number => {
    let lo = 0;
    if((encrypted[0] & 0x40) == 0) lo |= 0x01;
    if((encrypted[0] & 0x80) == 0) lo |= 0x02;
    if((encrypted[1] & 0x01) == 0) lo |= 0x04;
    if((encrypted[1] & 0x02) == 0) lo |= 0x08;
    if((encrypted[2] & 0x01) == 0) lo |= 0x10;
    if((encrypted[2] & 0x02) == 0) lo |= 0x20;
    if((encrypted[1] & 0x40) == 0) lo |= 0x40;
    if((encrypted[1] & 0x80) == 0) lo |= 0x80;

    let REG_SH1 = (encrypted[3] << 4) & 0xF0;
    if(encrypted[1] & 0x04) REG_SH1 |= 0x04;
    if(encrypted[1] & 0x08) REG_SH1 |= 0x08;
    if(encrypted[2] & 0x80) REG_SH1 |= 0x02;
    if(encrypted[2] & 0x40) REG_SH1 |= 0x01;

    const REG_SH2 = ((encrypted[2] << 2) & 0xF0) | ((encrypted[3] >> 4) & 0x0F);

    let SER0 = serial[2], SER1 = serial[0], SER2 = serial[1];
    
    for(let _ = 0; _ < lo + 4; ++_) {
        const t_bit = (SER0 >> 7) & 1;
        SER0 = ((SER0 << 1) & 0xFE) | ((SER1 >> 7) & 1);
        SER1 = ((SER1 << 1) & 0xFE) | ((SER2 >> 7) & 1);
        SER2 = ((SER2 << 1) & 0xFE) | t_bit;
    }

    const T1 = SER1 ^ REG_SH1, T2 = SER2 ^ REG_SH2;

    let hi = 0;
    if((T1 & 0x10) == 0) hi |= 0x04;
    if((T1 & 0x20) == 0) hi |= 0x08;
    if((T2 & 0x80) == 0) hi |= 0x02;
    if((T2 & 0x40) == 0) hi |= 0x01;
    if((T1 & 0x01) == 0) hi |= 0x40;
    if((T1 & 0x02) == 0) hi |= 0x80;
    if((T2 & 0x08) == 0) hi |= 0x20;
    if((T2 & 0x04) == 0) hi |= 0x10;

    return ((hi << 8) | lo) & 0xFFFF;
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