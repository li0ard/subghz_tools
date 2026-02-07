export const v1_crc = (bytes: Uint8Array | number[], count: number, offset: number): number => {
    let crc = 0;

    for (let i = 0; i < count; i++) {
        const b = bytes[i] & 0xFF;
        crc ^= (b & 0x0F) ^ (b >> 4);
    }

    crc = (crc + (offset & 0x0F)) & 0x0F;
    return crc;
}