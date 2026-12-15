function decodeUplink(input) {
    if (input.bytes.length !== 3) {
        return {
            errors: ["Invalid payload length"]
        };
    }

    const bpm = (
        (input.bytes[0] << 8) | input.bytes[1]
    ) / 10;

    const alerte = input.bytes[2];

    if (alerte > 2) {
        return {
            errors: ["Invalid alert state"]
        };
    }

    return {
        data: {
            bpm: bpm,
            alerte: alerte
        }
    };
}
