export const calculate_crc = (key: bigint): number => {
    const crcData = new Uint8Array(6);
    crcData[0] = Number((key >> 48n) & 0xFFn);
    crcData[1] = Number((key >> 40n) & 0xFFn);
    crcData[2] = Number((key >> 32n) & 0xFFn);
    crcData[3] = Number((key >> 24n) & 0xFFn);
    crcData[4] = Number((key >> 16n) & 0xFFn);
    crcData[5] = Number((key >> 8n) & 0xFFn);
    
    return v0_crc(crcData);
}

const v0_crc = (bytes: Uint8Array | number[]) => {
    let crc = 0;
    for (let i = 0; i < bytes.length; i++) {
        crc ^= bytes[i];
        for (let j = 0; j < 8; j++) {
            if ((crc & 0x80) !== 0) crc = ((crc << 1) ^ 0x7F) & 0xFF;
            else crc = (crc << 1) & 0xFF;
        }
    }
    return crc;
}