import { AbstractKeeloqImpl, encrypt, simple_learning } from "@li0ard/keeloq";
import { reverseKey } from "@li0ard/keeloq/dist/utils.js";

const v5_keystore_bytes = new TextEncoder().encode(process.env.KIAV5KEY!); // Not so easy :D
const v3v4_keystore = BigInt(`0x${process.env.KIAV3V4KEY}`); // Not so easy :D (x2)

const mixer_decode = (encrypted: number): number => {
    let s0 = (encrypted & 0xFF),
        s1 = (encrypted >> 8) & 0xFF,
        s2 = (encrypted >> 16) & 0xFF,
        s3 = (encrypted >> 24) & 0xFF;

    let round_idx = 1;
    for (let _ = 0; _ < 18; _++) {
        let r = v5_keystore_bytes[round_idx] & 0xFF;
        round_idx = (round_idx - 1) & 7;

        for (let __ = 0; __ < 8; __++) {
            let base = ((s3 & 0x40) == 0)
                ? ((s3 & 0x02) == 0 ? 0x74 : 0x2E)
                : ((s3 & 0x02) == 0 ? 0x3A : 0x5C);

            if (s2 & 8) base = ((base << 4) | (base >>> 4)) & 0xFF;
            if (s1 & 1) base = (base << 2) & 0x3F << 2;
            if (s0 & 1) base = (base << 1) & 0xFF;

            const temp = (s3 ^ s1) & 0xFF;

            s3 = ((s3 << 1) | ((s2 & 0x80) ? 1 : 0)) & 0xFF;
            s2 = ((s2 << 1) | ((s1 & 0x80) ? 1 : 0)) & 0xFF;
            s1 = ((s1 << 1) | ((s0 & 0x80) ? 1 : 0)) & 0xFF;
            s0 = (s0 << 1) & 0xFF;

            const chk = base ^ (r ^ temp);
            if (chk & 0x80) s0 |= 1;
            r = (r << 1) & 0xFF;
        }
    }
    
    return ((s3 << 24) | (s2 << 16) | (s1 << 8) | s0) >>> 0;
}

const mixer_encode = (payload: number): number => {
    let s0 = (payload & 0xFF),
        s1 = (payload >> 8) & 0xFF,
        s2 = (payload >> 16) & 0xFF,
        s3 = (payload >> 24) & 0xFF;

    let round_idx = 0;
    for (let _ = 0; _ < 18; _++) {
        let r = v5_keystore_bytes[round_idx] & 0xFF;
        round_idx = (round_idx + 1) & 7;

        let prev_s0 = s0;
        for (let __ = 0; __ < 8; __++) {
            let base = (s3 & 0x80) 
                ? ((s3 & 4) ? 0x5C : 0x3A) 
                : ((s3 & 4) ? 0x2E : 0x74);
            
            if (s2 & 0x10) base = ((base << 4) | (base >>> 4)) & 0xFF;
            if (s1 & 2) base = ((base & 0x3F) << 2) & 0xFF;
            if (prev_s0 & 2) base = (base << 1) & 0xFF;

            s0 = ((prev_s0 >>> 1) | ((s1 & 1) << 7)) & 0xFF;

            const feedback = (prev_s0 ^ s2) ^ r;
            const chk = ((feedback << 7) ^ base) & 0xFF;

            s1 = ((s1 >>> 1) | ((s2 & 1) << 7)) & 0xFF;
            s2 = ((s2 >>> 1) | ((s3 & 1) << 7)) & 0xFF;
            s3 = ((s3 >>> 1) | ((chk & 0x80) >> 0)) & 0xFF;

            r = (r >>> 1) & 0xFF;
            prev_s0 = s0;
        }
    }

    return ((s3 << 24) | (s2 << 16) | (s1 << 8) | s0) >>> 0;
}

export class KiaV5Impl extends AbstractKeeloqImpl {
    constructor(public serial: number, public btn: number, public counter = 1) { super(0n, serial, btn, counter); }

    public get hop_raw(): number { return (this.btn << 28 | (this.fix & 0x3FF) << 16 | this.counter) >>> 0; }
    public get hop(): number { return mixer_encode(this.hop_raw); }

    static decode(key: bigint): KiaV5Impl {
        const yek = reverseKey(key);
        const decrypted = mixer_decode(Number(yek & 0xFFFFFFFFn));

        return new KiaV5Impl(Number((yek >> 32n) & 0x0FFFFFFFn), Number((yek >> 60n) & 0x0Fn), decrypted & 0xFFFF);
    }
}

export class KiaV3V4Impl extends AbstractKeeloqImpl {
    constructor(public serial: number, public btn: number, public counter = 1) { super(v3v4_keystore, serial, btn, counter); }

    public get hop_raw(): number { return (this.btn << 28 | (this.fix & 0x3FF) << 16 | this.counter) >>> 0; }
    public get hop(): number { return encrypt(this.hop_raw, this.mfkey); }

    static decode(key: bigint) {
        const yek = reverseKey(key);
        const decrypted = simple_learning(Number(yek & 0xFFFFFFFFn), v3v4_keystore);

        return new KiaV3V4Impl(Number((yek >> 32n) & 0x0FFFFFFFn), Number((yek >> 60n) & 0x0Fn), decrypted.cnt & 0xFFFF);
    }
}

export const v3v4_crc = (bytes: number[] | Uint8Array): number => {
    let crc = 0;

    for (let i = 0; i < 8; i++) {
        const byte = bytes[i] & 0xFF;
        crc ^= (byte & 0x0F) ^ (byte >> 4);
    }

    return crc;
}

export const v1_crc = (bytes: Uint8Array | number[], count: number, offset: number): number => {
    let crc = 0;

    for (let i = 0; i < count; i++) {
        const b = bytes[i] & 0xFF;
        crc ^= (b & 0x0F) ^ (b >> 4);
    }

    crc = (crc + (offset & 0x0F)) & 0x0F;
    return crc;
}