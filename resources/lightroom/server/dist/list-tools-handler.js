import { TOOL_CONTRACTS } from "./tool-contracts.js";
export function publishedInputSchema(schema) {
    const published = { ...schema };
    // Claude Code drops tools with root combinators; private validation keeps them.
    delete published.oneOf;
    delete published.anyOf;
    delete published.allOf;
    return published;
}
export const TOOL_DEFINITIONS = TOOL_CONTRACTS.map(({ name, title, annotations, description, inputSchema, alwaysLoad }) => ({
    name,
    title,
    annotations,
    description,
    inputSchema: publishedInputSchema(inputSchema),
    ...(alwaysLoad ? { _meta: { "anthropic/alwaysLoad": true } } : {}),
}));
export function listToolsHandler(toolsets = new Set(["core"]), readOnly = false) {
    return { tools: TOOL_DEFINITIONS.filter((_tool, index) => {
            const contract = TOOL_CONTRACTS[index];
            return toolsets.has(contract.toolset) && (!readOnly || contract.annotations.readOnlyHint === true);
        }) };
}
