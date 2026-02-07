export const not = (w: bigint): bigint => {
    const MAX_UINT64 = (1n << 64n) - 1n;
    return MAX_UINT64 - (w & MAX_UINT64);
}

const CRC_MATRIX = [0xDA, 0xB5, 0x55, 0x6A, 0xAA, 0xAA, 0xAA, 0xD5, 0xB6, 0x6C, 0xCC, 0xD9, 0x99, 0x99, 0x99, 0xB3,
    0x71, 0xE3, 0xC3, 0xC7, 0x87, 0x87, 0x87, 0x8F, 0x0F, 0xE0, 0x3F, 0xC0, 0x7F, 0x80, 0x7F, 0x80,
    0x00, 0x1F, 0xFF, 0xC0, 0x00, 0x7F, 0xFF, 0x80, 0x00, 0x00, 0x00, 0x3F, 0xFF, 0xFF, 0xFF, 0x80,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x7F, 0x23, 0x12, 0x94, 0x84, 0x35, 0xF4, 0x55, 0x84];

const popcount8 = (x: number): number => {
    let count = 0;
    let value = x & 0xFF;
    while (value) {
        count += value & 1;
        value >>= 1;
    }
    return count;
}

export const calculateCrc = (buf: Uint8Array): number => {
    let crc = 0;
  
    for (let row = 0; row < 8; row++) {
        let xorSum = 0;
        for (let col = 0; col < 8; col++) {
            xorSum ^= CRC_MATRIX[row * 8 + col] & buf[col + 1];
        }
        const parity = popcount8(xorSum) & 1;
        if (parity) {
            crc |= (1 << row);
        }
    }
  
    return crc & 0xFF;
}

export const verify_crc = (key1: bigint, key2: number): boolean => {
    const buf = new Uint8Array(16);

    for (let i = 0; i < 8; i++) buf[i] = Number((key1 >> BigInt(56 - i * 8)) & BigInt(0xFF));

    buf[8] = (key2 >> 8) & 0xFF;

    const calculatedCrc = calculateCrc(buf);
    const receivedCrc = ((key2 & 0xFF) ^ 0x80) & 0xFF;

    return calculatedCrc === receivedCrc;
}