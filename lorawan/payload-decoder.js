// LoRaPulse - formatteur TTN uplink, compatible V1/V2.
// ECMAScript 5.1, aucune dépendance.
function decodeUplink(input) {
    var b = input.bytes;
    var port = input.fPort;
    if (!Array.isArray(b)) return {errors: ["Payload absent"]};
    for (var i = 0; i < b.length; i++) {
        if (typeof b[i] !== "number" || b[i] % 1 !== 0 || b[i] < 0 || b[i] > 255)
            return {errors: ["Octet invalide"]};
    }
    if (port === 1) {
        if (b.length !== 3) return {errors: ["Longueur mesure invalide"]};
        var raw = b[0] * 256 + b[1];
        var alerte = b[2];
        if (alerte > 5 || (raw !== 0 && (raw < 100 || raw > 2520)))
            return {errors: ["Mesure hors format LoRaPulse"]};
        // 0 = mesure absente, pas une fréquence cardiaque réelle.
        var valid = raw !== 0 && alerte !== 4 && alerte !== 5;
        return {data: {kind: "measurement", bpm: valid ? raw / 10 : 0,
            bpm_valid: valid, alerte: alerte}};
    }
    if (port === 11) {
        if (b.length !== 4 || b[0] !== 2 || b[3] > 1)
            return {errors: ["Acquittement de configuration invalide"]};
        return {data: {kind: "config_ack", version: 2,
            request_id: b[1] * 256 + b[2], result: b[3]}};
    }
    return {errors: ["FPort non pris en charge"]};
}
