import { AbstractKeeloqImpl, encrypt, simple_learning } from "@li0ard/keeloq";
import { reverseKey } from "@li0ard/keeloq/dist/utils.js";

const v3v4_keystore = BigInt(`0x${process.env.KIAV3V4KEY}`); // Not so easy :D 

export const v3v4_crc = (bytes: number[] | Uint8Array): number => {
    let crc = 0;

    for (let i = 0; i < 8; i++) {
        const byte = bytes[i] & 0xFF;
        crc ^= (byte & 0x0F) ^ (byte >> 4);
    }

    return crc;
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