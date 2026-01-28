import { readFileSync } from "fs";
import { parseToDurationsArray, SubGHzDecoder } from "./common/index.js";
import { KiaV5Protocol } from "./protocols/kia_v5.js";
import { SubaruProtocol } from "./protocols/subaru.js";
import { KiaV1Protocol } from "./protocols/kia_v1.js";
import { FordV0Protocol } from "./protocols/ford_v0.js";
import { KiaV3V4Protocol } from "./protocols/kia_v3_v4.js";
import { LegrandProtocol } from "./protocols/legrand.js";
import { PrincetonProtocol } from "./protocols/princeton.js";

const protocols: Record<string, SubGHzDecoder> = {
    kiav1: new KiaV1Protocol(),
    kiav3v4: new KiaV3V4Protocol(),
    kiav5: new KiaV5Protocol(),
    subaru: new SubaruProtocol(),
    ford: new FordV0Protocol(),

    // idk for what
    legrand: new LegrandProtocol(),
    princeton: new PrincetonProtocol()
}

if(process.argv.length < 3) {
    console.log("Usage: bun src/index.ts [path to .sub]");
    process.exit(0);
}

const signals = parseToDurationsArray(readFileSync(process.argv[2], "utf-8"));

for(const protocol of Object.keys(protocols)) {
    const decoded = protocols[protocol].decode(signals);
    if(decoded.length != 0) {
        console.log(`${protocol.toUpperCase()}:`);
        for(const packet of decoded) {
            // This's ugly, ikr
            console.log(`- Key: ${packet.key.toString(16)}`);
            if(packet.key2) console.log(`  Key2: ${packet.key2.toString(16)}`);
            if(packet.bitCount) console.log(`  Bit count: ${packet.bitCount}`);
            if(packet.crc) console.log(`  CRC: ${packet.crc.toString(16)}`);
            if(packet.crcValid != undefined) console.log(`  CRC valid: ${packet.crcValid}`);
            if(packet.te) console.log(`  TE: ${packet.te} us`);
            if(packet.gt) console.log(`  GT: TE * ${packet.gt}`);
            if(packet.decoded) {
                const decoded = packet.decoded;
                console.log(`  Decoded:`);
                if(decoded.serial) console.log(`    Serial: ${decoded.serial.toString(16)}`);
                if(decoded.button) console.log(`    Button: ${decoded.button.toString(16)}`);
                if(decoded.counter) console.log(`    Counter: ${decoded.counter.toString(16)}`);
                if(decoded.crc) console.log(`    CRC: ${decoded.crc.toString(16)}`);
                if(decoded.crcValid != undefined) console.log(`    CRC valid: ${decoded.crcValid}`);
            }
        }
        console.log(`+=====================+`);
    }
}