import { readFileSync } from "fs";
import { parseToDurationsArray, SubGHzDecoder } from "./common/index.js";
import {
    FiatV0Protocol,
    FordV0Protocol,
    KiaV0Protocol,
    KiaV1Protocol,
    KiaV2Protocol,
    KiaV3V4Protocol,
    KiaV5Protocol,
    SubaruProtocol,
    SuzukiProtocol
} from "./protocols/index.js";

const PROTOCOLS = new Map<string, SubGHzDecoder>([
    ["fiat", new FiatV0Protocol()],
    ["ford", new FordV0Protocol()],
    ["kiav0", new KiaV0Protocol()],
    ["kiav1", new KiaV1Protocol()],
    ["kiav2", new KiaV2Protocol()],
    ["kiav3v4", new KiaV3V4Protocol()],
    ["kiav5", new KiaV5Protocol()],
    ["subaru", new SubaruProtocol()],
    ["suzuki", new SuzukiProtocol()],
]);

if(process.argv.length < 3) {
    console.log("Usage: bun src/index.ts [path to .sub]");
    process.exit(0);
}

const signals = parseToDurationsArray(readFileSync(process.argv[2], "utf-8"));

for(const protocol of PROTOCOLS.keys()) {
    const decoded = PROTOCOLS.get(protocol)!.decode(signals);
    if(decoded.length != 0) {
        console.log(`${protocol.toUpperCase()}:`);
        for(const packet of decoded) {
            // This's ugly, ikr
            console.log(`- Key: ${packet.key.toString(16)}`);
            if(packet.version) console.log(`  Version: ${packet.version}`);
            if(packet.key2) console.log(`  Key2: ${packet.key2.toString(16)}`);
            if(packet.bitCount) console.log(`  Bit count: ${packet.bitCount}`);
            if(packet.crc != undefined) console.log(`  CRC: ${packet.crc.toString(16)}`);
            if(packet.crcValid != undefined) console.log(`  CRC valid: ${packet.crcValid}`);
            if(packet.te) console.log(`  TE: ${packet.te} us`);
            if(packet.gt) console.log(`  GT: TE * ${packet.gt}`);
            if(packet.decoded) {
                const decoded = packet.decoded;
                console.log(`  Decoded:`);
                if(decoded.serial) console.log(`    Serial: ${decoded.serial.toString(16)}`);
                if(decoded.button) console.log(`    Button: ${decoded.button.toString(16)}`);
                if(decoded.counter) console.log(`    Counter: ${decoded.counter.toString(16)}`);
                if(decoded.crc != undefined) console.log(`    CRC: ${decoded.crc.toString(16)}`);
                if(decoded.crcValid != undefined) console.log(`    CRC valid: ${decoded.crcValid}`);
            }
        }
        console.log(`+=====================+`);
    }
}