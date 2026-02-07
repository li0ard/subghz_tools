export const v2_crc = (data: bigint): number => {
    const shifted = data >> 4n;
    const masked = shifted & 0xffffffffffffn;

    const bytes = new Uint8Array(6);
    for (let i = 0; i < 6; i++) bytes[i] = Number((masked >> BigInt((5 - i) * 8)) & 0xFFn);

    let checksum = 0;
    for (let i = 0; i < 6; i++) {
        checksum ^= (bytes[i] & 0x0F);
        checksum ^= (bytes[i] >> 4);
    }

    return (checksum + 1) & 0x0F;
}