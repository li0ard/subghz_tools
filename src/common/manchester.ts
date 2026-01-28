export enum ManchesterEvent {
    ShortLow = 0,
    ShortHigh = 2,
    LongLow = 4,
    LongHigh = 6,
    Reset = 8
}

export enum ManchesterState {
    Start1 = 0,
    Mid1,
    Mid0,
    Start0
}

export interface ManchesterResult {
    success: boolean;
    nextState: ManchesterState;
    data?: boolean;
}

const transitions = [0b00000001, 0b10010001, 0b10011011, 0b11111011];
const manchester_reset_state = ManchesterState.Mid1;

export const manchester_advance = (state: ManchesterState, event: ManchesterEvent): ManchesterResult => {
    let new_state: ManchesterState;

    if (event === ManchesterEvent.Reset) {
        new_state = manchester_reset_state;
        return { success: false, nextState: new_state };
    }

    new_state = (transitions[state] >> event) & 0x3;
    if (new_state === state) {
        new_state = manchester_reset_state;
        return { success: false, nextState: new_state };
    }
    
    if (new_state === ManchesterState.Mid0) return { success: true, nextState: new_state, data: false };
    else if (new_state === ManchesterState.Mid1) return { success: true, nextState: new_state, data: true };
    
    return { success: false, nextState: new_state };
}