import { shallowReactive } from 'vue'
import { messageOf } from './errors'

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

    /** A returning panel reloads the account even if its previous write failed. */
    async function wait(id: number): Promise<string | null> {
        const operation = pending.get(id)
        if (!operation) return null
        try {
            await operation
            return null
        } catch (error) {
            return messageOf(error)
        }
    }

    return { has, run, wait }
}
