import { validateToolArgs } from "./validate-args.js";
import { findDuplicateGroups } from "./duplicate-groups.js";
import { getPhotoStats } from "./photo-stats.js";
import { cropPreview, regionRenderArgs } from "./preview-region.js";
import { PREVIEW_SIZES } from "./preview-sizes.js";
function isImagePayload(result) {
    if (typeof result !== "object" || result === null || !("image" in result))
        return false;
    const { image } = result;
    return typeof image === "object" && image !== null
        && "data" in image && typeof image.data === "string"
        && "mime_type" in image && typeof image.mime_type === "string";
}
// A plugin result carrying `image` (get_photo_preview) becomes an MCP image
// block. The rest of the result still comes first as JSON text, as for every
// other tool, without the base64 data repeated in it.
function successContent(result) {
    if (typeof result === "object" && result !== null && "previews" in result
        && Array.isArray(result.previews)) {
        const images = [];
        const previews = result.previews.map((preview) => {
            if (!isImagePayload(preview))
                return preview;
            const { image, ...rest } = preview;
            images.push({ type: "image", data: image.data, mimeType: image.mime_type });
            return { ...rest, image_index: images.length };
        });
        return [{ type: "text", text: JSON.stringify({ ...result, previews }) }, ...images];
    }
    if (isImagePayload(result)) {
        const { image, ...rest } = result;
        return [
            { type: "text", text: JSON.stringify(rest) },
            { type: "image", data: image.data, mimeType: image.mime_type },
        ];
    }
    return [{ type: "text", text: JSON.stringify(result) }];
}
export const NOT_CONNECTED_MESSAGE = "Lightroom plugin not connected. Bring Lightroom to the front or click 'Start Server' in Plug-in Manager.";
export const NOT_CONNECTED_DETAILS = "Lightroom plugin not connected. If Lightroom is already open, bring its window to the front once: " +
    "Lightroom starts plug-ins only after its window is first activated, so a Lightroom launched hidden or " +
    "in the background has not started the server yet. Otherwise open Lightroom and click 'Start Server' " +
    "in Plug-in Manager.";
export function createCallToolHandler(deps) {
    return async (name, args, options) => {
        const invalid = validateToolArgs(name, args);
        if (invalid) {
            return {
                content: [{ type: "text", text: invalid }],
                isError: true,
            };
        }
        await deps.settleReadiness?.();
        if (!deps.isReady()) {
            return {
                content: [{ type: "text", text: deps.notReadyMessage?.() ?? NOT_CONNECTED_MESSAGE }],
                isError: true,
            };
        }
        try {
            if (name === "get_photo_preview") {
                const previewArgs = args;
                if (typeof previewArgs.size === "string") {
                    args = { ...previewArgs, size: PREVIEW_SIZES[previewArgs.size] };
                }
            }
            if (name === "find_duplicate_groups") {
                return { content: successContent(await findDuplicateGroups(deps.dispatcher, args, options)) };
            }
            if (name === "get_photo_stats") {
                const { photo_ids } = args;
                return { content: successContent(await getPhotoStats(deps.dispatcher, photo_ids, options)) };
            }
            const region = name === "get_photo_preview" ? args.region : undefined;
            const params = region ? regionRenderArgs(args) : args;
            const resp = options
                ? await deps.dispatcher.call(name, params, undefined, options)
                : await deps.dispatcher.call(name, params);
            if (resp.error) {
                return {
                    content: [{ type: "text", text: `Error: ${resp.error}` }],
                    isError: true,
                };
            }
            if (region && options?.signal?.aborted)
                throw new Error("Request cancelled");
            return { content: successContent(region ? cropPreview(resp.result, region) : resp.result) };
        }
        catch (e) {
            return {
                content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }],
                isError: true,
            };
        }
    };
}
