import { shallowReactive } from 'vue'
import { isForbidden, messageOf } from './errors'

/** Serialize writes per principal and let a returning selection wait for them. */
export function principalWrites() {
    const pending = shallowReactive(new Map<number, Promise<unknown>>())
    const failures = new Map<number, string>()

    function has(id: number): boolean {
        return pending.has(id)
    }

    async function run<T>(id: number, write: () => Promise<T>): Promise<T> {
        if (pending.has(id)) throw new Error('A write is already pending.')
        failures.delete(id)
        const operation = write().catch((error: unknown) => {
            if (!isForbidden(error)) failures.set(id, messageOf(error))
            throw error
        }).finally(() => pending.delete(id))
        pending.set(id, operation)
        return operation
    }

    /** A returning panel reloads the account even if its previous write failed. */
    async function wait(id: number): Promise<void> {
        await pending.get(id)?.catch(() => undefined)
    }

    /** Display a failure without consuming it during a failed reload. */
    function peekError(id: number): string | null {
        return failures.get(id) ?? null
    }

    /** Consume the failure after a successful reload. */
    function takeError(id: number): string | null {
        const error = failures.get(id)
        failures.delete(id)
        return error ?? null
    }

    return { has, run, wait, peekError, takeError }
}
