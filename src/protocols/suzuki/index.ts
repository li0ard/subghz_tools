import { BitSequence, inRange, SubGHzDecoder } from "../../common/index.js";

const SUZUKI_CONFIG = {
    te_short: 250,
    te_long: 500,
    te_delta: 99,
    gap_time: 2000,
    gap_delta: 399,
    preamble_threshold: 300,
    key_bits: 64
}

const suzuki_crc = (data: Uint8Array): number => {
    let crc = 0xf;

    for (let i = 0; i < 7; i++) {
        crc ^= data[i];

        for (let i = 0; i < 8; i++) {
            if (crc & 0x80) crc = ((crc << 1) ^ 0x7f) & 0xFF;
            else crc = (crc << 1) & 0xFF;
        }
    }

    return crc;
}

enum SuzukiDecoderStep {
    Reset = 0,
    CountPreamble,
    DecodeData
}

export enum SuzukiButton {
    PANIC = 1,
    BOOT,
    LOCK,
    UNLOCK
}

export interface SuzukiPacket {
    key: bigint;
    decoded: {
        serial: number;
        button: SuzukiButton;
        counter: number;
        crc: number;
        crcValid: boolean;
    }
}

export class SuzukiProtocol extends SubGHzDecoder<SuzukiPacket> {
    protected decoderState = {
        step: SuzukiDecoderStep.Reset,
        header_count: 0,
        decoded_data: 0n,
        data: BitSequence.create(),
        bit_count: 0,
        te_last: 0
    }

    private addBit(instance: typeof this.decoderState, bit: boolean): void {
        instance.decoded_data = (instance.decoded_data << 1n) | BigInt(bit ? 1 : 0);
        if(bit) instance.data.addOne();
        else instance.data.addZero();
        instance.bit_count++;
    }
    

    reset() {
        this.decoderState = {
            step: SuzukiDecoderStep.Reset,
            header_count: 0,
            decoded_data: 0n,
            data: BitSequence.create(),
            bit_count: 0,
            te_last: 0
        }
    }

    feed(level: boolean, duration: number, onPacket: (packet: SuzukiPacket) => any): void {
        const { te_short, te_long, te_delta, gap_time,  gap_delta, preamble_threshold,  key_bits } = SUZUKI_CONFIG;
        const state = this.decoderState;

        switch(state.step) {
            case SuzukiDecoderStep.Reset:
                if (level && inRange(duration, te_short, te_delta)) {
                    state.decoded_data = 0n;
                    state.data = BitSequence.create();
                    state.bit_count = 0;
                    state.step = SuzukiDecoderStep.CountPreamble;
                    state.header_count = 0;
                }
            break;
            case SuzukiDecoderStep.CountPreamble:
                if (level) {
                    if (state.header_count >= preamble_threshold) {
                        if (inRange(duration, te_long, te_delta)) {
                            state.step = SuzukiDecoderStep.DecodeData;
                            this.addBit(state, true);
                        }
                    }
                } else {
                    if (inRange(duration, te_short, te_delta)) {
                        state.header_count++;
                        state.te_last = duration;
                    }
                    else state.step = SuzukiDecoderStep.Reset;
                }
            break;
            case SuzukiDecoderStep.DecodeData:
                if (level) {
                    if (inRange(duration, te_short, te_delta)) this.addBit(state, false);
                    else if (inRange(duration, te_long, te_delta)) this.addBit(state, true);
                  } else {
                    if (inRange(duration, gap_time, gap_delta)) {
                        if (state.bit_count === key_bits) {
                            const key = state.decoded_data;
                            const data_high = Number(key >> 32n);
                            const data_low = Number(key & 0xFFFFFFFFn);
                            
                            const serial = ((data_high & 0xFFF) << 16) | (data_low >> 16);;
                            const button = (data_low >> 12) & 0xF;
                            const counter = (data_high << 4) >> 16;
                            const crc = (data_low & 0xFFF) >> 4;

                            onPacket({
                                key,
                                decoded: {
                                    serial, button, counter, crc,
                                    crcValid: crc == suzuki_crc(state.data.shr(4).toBytes())
                                }
                            });
                        }
                        state.step = SuzukiDecoderStep.Reset;
                        state.decoded_data = 0n;
                        state.data = BitSequence.create();
                        state.bit_count = 0;
                        state.header_count = 0;
                    }
                }
            break;
        }
    }
}