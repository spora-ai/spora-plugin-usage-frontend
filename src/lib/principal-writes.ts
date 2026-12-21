import { shallowReactive } from 'vue'

/** Serialize writes per principal and let a returning selection wait for them. */
export function principalWrites() {
    const pending = shallowReactive(new Map<number, Promise<unknown>>())

    function has(id: number): boolean {
        return pending.has(id)
    }

    async function run<T>(id: number, write: () => Promise<T>): Promise<T> {
        if (pending.has(id)) throw new Error('A write is already pending.')
        const operation = write().finally(() => pending.delete(id))
        pending.set(id, operation)
        return operation
    }

    async function wait(id: number): Promise<void> {
        const operation = pending.get(id)
        if (operation) {
            // Reload the authoritative state even when the write failed.
            try { await operation } catch { /* The writer reports the error. */ }
        }
    }

    return { has, run, wait }
}
