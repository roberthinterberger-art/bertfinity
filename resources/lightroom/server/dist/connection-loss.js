/**
 * Runs `onExpired` once a lost plugin connection has stayed down for `ms`.
 * Answers to calls sent before a loss never arrive, so they fail here instead
 * of waiting for their full timeout.
 */
export class ConnectionLossDeadline {
    ms;
    onExpired;
    timer = null;
    constructor(ms, onExpired) {
        this.ms = ms;
        this.onExpired = onExpired;
    }
    start() {
        if (this.timer)
            return;
        this.timer = setTimeout(() => {
            this.timer = null;
            this.onExpired();
        }, this.ms);
    }
    clear() {
        if (!this.timer)
            return;
        clearTimeout(this.timer);
        this.timer = null;
    }
}
