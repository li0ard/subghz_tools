export const decode_count = (encrypted: Uint8Array, serial: Uint8Array): number => {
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