import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Bertfinity: eigener Ordner (nicht der von lightroom-mcp), damit sich beide nicht stören.
export function tokenFilePath() {
    return (process.env.LIGHTROOM_MCP_TOKEN_PATH ??
        path.join(os.homedir(), ".config", "bertfinity-fotobruecke", "token"));
}
// Bertfinity: Das Lightroom-Plugin kann keine Dateirechte setzen (kein chmod in Lua).
// Darum macht es der Server bei jedem Lesen: Ordner nur für den Nutzer (700), Datei 600.
function tightenPermissions(p) {
    try {
        fs.chmodSync(path.dirname(p), 0o700);
    }
    catch { /* egal */ }
    try {
        fs.chmodSync(p, 0o600);
    }
    catch { /* egal */ }
}
export function readToken() {
    const p = tokenFilePath();
    let raw;
    try {
        raw = fs.readFileSync(p, "utf8");
    }
    catch {
        throw new Error(`Token file not found at ${p}. ` +
            `Open Lightroom Classic; the Bertfinity Fotobruecke plug-in starts by itself (Plug-in Manager: Start Server).`);
    }
    tightenPermissions(p);
    const token = raw.trim();
    if (!token)
        throw new Error(`Token file ${p} is empty`);
    return token;
}
