export class Dispatcher {
    pending = new Map();
    idCounter = 0;
    timeoutMs;
    actionTimeoutsMs;
    send;
    getToken;
    log;
    constructor(opts) {
        this.send = opts.send;
        this.getToken = opts.getToken;
        this.timeoutMs = opts.timeoutMs ?? 30_000;
        this.actionTimeoutsMs = opts.actionTimeoutsMs ?? {};
        this.log = opts.log ?? ((msg) => console.error(msg));
    }
    handleResponseLine(line) {
        let resp;
        try {
            resp = JSON.parse(line);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.log(`Bad JSON from plugin (${msg}): ${line}`);
            return;
        }
        if (typeof resp !== "object" || resp === null || Array.isArray(resp)) {
            this.log(`Non-object JSON from plugin: ${line}`);
            return;
        }
        const event = resp;
        if (event.progressFor && event.progress) {
            this.pending.get(event.progressFor)?.onProgress?.(event.progress);
            return;
        }
        const p = this.pending.get(resp.id);
        if (!p) {
            this.log(`Response for unknown id: ${resp.id}`);
            return;
        }
        clearTimeout(p.timer);
        p.cleanup();
        this.pending.delete(resp.id);
        p.resolve(resp);
    }
    async call(action, params, timeoutOverrideMs, options) {
        const id = `req_${Date.now()}_${this.idCounter++}`;
        // A non-positive override means "no override": `0` would otherwise arm a
        // 0 ms timer that rejects on the next tick.
        const override = timeoutOverrideMs ?? this.actionTimeoutsMs[action];
        const timeoutMs = override !== undefined && override > 0 ? override : this.timeoutMs;
        if (options?.signal?.aborted)
            throw new Error("Request cancelled");
        const cancel = () => {
            if (this.pending.has(id)) {
                this.send(JSON.stringify({ hello: this.getToken(), action: "cancel", params: { request_id: id } }));
            }
        };
        const responsePromise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                options?.signal?.removeEventListener("abort", cancel);
                this.pending.delete(id);
                reject(new Error(`Plugin response timeout (${timeoutMs / 1000}s)`));
            }, timeoutMs);
            this.pending.set(id, { resolve, reject, timer, onProgress: options?.onProgress,
                cleanup: () => options?.signal?.removeEventListener("abort", cancel) });
            options?.signal?.addEventListener("abort", cancel, { once: true });
        });
        const cleanup = () => {
            const p = this.pending.get(id);
            if (p) {
                clearTimeout(p.timer);
                p.cleanup();
            }
            this.pending.delete(id);
        };
        let payload;
        try {
            payload = JSON.stringify({ hello: this.getToken(), id, action, params: params ?? {}, reportProgress: Boolean(options?.onProgress) });
        }
        catch (err) {
            cleanup();
            throw err;
        }
        if (!this.send(payload)) {
            cleanup();
            throw new Error("Failed to send request to plugin (socket dropped)");
        }
        return responsePromise;
    }
    rejectPending(reason) {
        for (const [id, p] of this.pending) {
            clearTimeout(p.timer);
            p.cleanup();
            this.pending.delete(id);
            p.reject(new Error(reason));
        }
    }
    pendingCount() {
        return this.pending.size;
    }
}
