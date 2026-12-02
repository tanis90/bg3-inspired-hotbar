// Coalesces a burst of Item document events into one UI transaction.
// No fixed 1.5s wait: the default scheduler is a microtask, so synchronous
// Foundry hook bursts (e.g. one embedded-document update) flush together.

function defaultSchedule(callback) {
    if (typeof queueMicrotask === "function") queueMicrotask(callback);
    else Promise.resolve().then(callback);
}

export class ItemEventBatcher {
    /**
     * @param {(events: Array<object>) => Promise<void>|void} flush
     * @param {{schedule?: (cb: () => void) => void}} [options]
     */
    constructor(flush, { schedule } = {}) {
        this.flush = flush;
        this.schedule = schedule ?? defaultSchedule;
        this.events = [];
        this.scheduled = false;
        this._flushPromise = null;
    }

    push(event) {
        this.events.push(event);
        if (!this.scheduled) {
            this.scheduled = true;
            this.schedule(() => {
                this.flushNow().catch((error) => {
                    console.error("BG3 Hotbar | Batched item update failed:", error);
                });
            });
        }
        return this._flushPromise;
    }

    async flushNow() {
        if (!this.scheduled && this.events.length === 0) return;
        const events = this.events;
        this.events = [];
        this.scheduled = false;
        if (events.length === 0) return;
        this._flushPromise = Promise.resolve(this.flush(events));
        return this._flushPromise;
    }

    get pending() {
        return this.events.length;
    }
}
