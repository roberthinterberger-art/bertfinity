const HELP = `bertfinity-fotobruecke — MCP bridge to Adobe Lightroom Classic (Bertfinity build of lightroom-mcp)

USAGE
  index.js [stdio]            Run MCP over stdio (default)
  index.js --help | --version

ENV
  LIGHTROOM_MCP_REQUEST_PORT   plugin request port  (default 58773)
  LIGHTROOM_MCP_RESPONSE_PORT  plugin response port (default 58774)
  LIGHTROOM_MCP_TOOLSETS       core plus develop, masks, or all (default core)
  LIGHTROOM_MCP_READ_ONLY      hide and refuse writes: true/1 or false/0 (default false)
  LIGHTROOM_MCP_TOKEN_PATH     auth token file      (default ~/.config/bertfinity-fotobruecke/token)
`;
export function parseCli(argv) {
    const args = argv.slice(2);
    if (args.length === 0)
        return { command: "stdio" };
    const first = args[0];
    if (first === "--help" || first === "-h")
        return { command: "help" };
    if (first === "--version" || first === "-v")
        return { command: "version" };
    if (first === "stdio")
        return { command: "stdio" };
    throw new Error(`Unknown command: ${first}\n\n${HELP}`);
}
export function helpText() {
    return HELP;
}
