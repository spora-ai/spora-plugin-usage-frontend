import { expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import BudgetTab from '../src/components/BudgetTab.vue'
import LimitsTab from '../src/components/LimitsTab.vue'
import { useUsageStore } from '../src/stores/usage'
import { useGrantWrites, useLimitWrites } from '../src/stores/principal-writes'
import { buildHost, forbidden } from './helpers/host'

function fixture() {
    let balance = 250
    let cap = 100
    let readFails = false
    let finish!: () => void
    let fail!: (error: Error) => void
    const pending = new Promise<void>((resolve, reject) => {
        finish = resolve
        fail = reject
    })
    const row = () => ({
        window: 'month', window_size: 1, unit: 'credits', cap,
        mode: 'hard', enabled: true, spend: 0, remaining: cap,
    })
    const host = buildHost({
        isAdmin: true,
        get: {
            '/usage/principals': () => ({ principals: [{ id: 12, type: 'user', name: 'A', balance }] }),
            '/usage/principals/12': () => {
                if (readFails) throw new Error('Load unavailable')
                return {
                    principal: { id: 12, type: 'user', name: 'A' }, balance,
                    limits: [row()], spend: { credits_30d: 0, total_tokens_30d: 0 },
                }
            },
            '/usage/defaults': () => ({ defaults: { all: [], user: [], group: [] } }),
        },
        put: {
            '/usage/principals/12/credits': async () => {
                await pending
                balance += 100
                return { balance }
            },
            '/usage/principals/12/limits': async () => {
                await pending
                cap = 200
                return { limits: [row()] }
            },
        },
    })
    const pinia = createPinia()
    setActivePinia(pinia)
    useUsageStore().selectedPrincipalId = 12
    const open = (component: typeof BudgetTab | typeof LimitsTab) => mount(component, {
        props: { hostContext: host.context, idPrefix: 'usage' },
        global: { plugins: [pinia] },
    })
    const reads = () => host.api.get.mock.calls.filter(([path]) => path === '/usage/principals/12')
    return { host, open, finish, fail, reads, failReads: (value: boolean) => { readFails = value } }
}

it('waits for a grant after returning to Budget', async () => {
    const { host, open, finish, reads } = fixture()
    let tab = open(BudgetTab)
    await flushPromises()
    await tab.get('[data-testid="usage-grant-amount"]').setValue('100')
    await tab.get('[data-testid="usage-grant-form"]').trigger('submit')
    tab.unmount()
    tab = open(BudgetTab)
    await flushPromises()
    expect(reads()).toHaveLength(1)
    expect(tab.find('[data-testid="usage-grant-submit"]').exists()).toBe(false)
    finish()
    await flushPromises()
    expect(tab.get('[data-testid="usage-budget-balance"]').text()).toContain('350')
    expect(host.api.put).toHaveBeenCalledTimes(1)
    tab.unmount()
})

it('waits for a limits save after returning to Limits', async () => {
    const { host, open, finish, reads } = fixture()
    let tab = open(LimitsTab)
    await flushPromises()
    await tab.get('[data-testid="usage-limit-cap-0"]').setValue('200')
    await tab.get('[data-testid="usage-limits-save"]').trigger('click')
    tab.unmount()
    tab = open(LimitsTab)
    await flushPromises()
    expect(reads()).toHaveLength(1)
    expect(tab.find('[data-testid="usage-limits-save"]').exists()).toBe(false)
    finish()
    await flushPromises()
    expect(host.api.put).toHaveBeenCalledTimes(1)
    expect(tab.get<HTMLInputElement>('[data-testid="usage-limit-cap-0"]').element.value).toBe('200')
    await tab.get('[data-testid="usage-limits-save"]').trigger('click')
    await flushPromises()
    expect(host.api.put).toHaveBeenLastCalledWith('/usage/principals/12/limits', {
        limits: [expect.objectContaining({ cap: 200 })],
    })
    tab.unmount()
})

it('reports a rejected grant to a returning panel and reloads the balance', async () => {
    const { open, fail } = fixture()
    const original = open(BudgetTab)
    await flushPromises()
    await original.get('[data-testid="usage-grant-amount"]').setValue('100')
    await original.get('[data-testid="usage-grant-form"]').trigger('submit')
    original.unmount()
    const tab = open(BudgetTab)
    await flushPromises()
    fail(new Error('Grant rejected'))
    await flushPromises()
    expect(tab.get('[data-testid="usage-budget-action-error"]').text()).toBe('Grant rejected')
    expect(tab.get('[data-testid="usage-budget-balance"]').text()).toContain('250')
    tab.unmount()
})

it('honours an admin denial even after leaving Limits', async () => {
    const { open, fail } = fixture()
    const tab = open(LimitsTab)
    await flushPromises()
    await tab.get('[data-testid="usage-limits-save"]').trigger('click')
    tab.unmount()
    fail(forbidden())
    await flushPromises()
    expect(useUsageStore().adminDenied).toBe(true)
})

it.each([true, false])('shows a rejected save once when the panel was absent: %s', async (absent) => {
    const { open, fail } = fixture()
    let tab = open(LimitsTab)
    await flushPromises()
    await tab.get('[data-testid="usage-limits-save"]').trigger('click')
    if (absent) tab.unmount()
    fail(new Error('Save rejected'))
    await flushPromises()
    if (absent) {
        tab = open(LimitsTab)
        await flushPromises()
    }
    expect(tab.get('[data-testid="usage-limits-save-error"]').text()).toBe('Save rejected')
    tab.unmount()
    tab = open(LimitsTab)
    await flushPromises()
    expect(tab.find('[data-testid="usage-limits-save-error"]').exists()).toBe(false)
    tab.unmount()
})

it.each(['budget', 'limits'] as const)('retains the %s write error through a failed reload', async (kind) => {
    const { open, fail, failReads } = fixture()
    const component = kind === 'budget' ? BudgetTab : LimitsTab
    const writes = kind === 'budget' ? useGrantWrites() : useLimitWrites()
    const errorSelector = kind === 'budget' ? '[data-testid="usage-budget-action-error"]' : '[data-testid="usage-limits-save-error"]'
    const loadSelector = kind === 'budget' ? '[data-testid="usage-budget-error"]' : '[data-testid="usage-limits-error"]'
    let tab = open(component)
    await flushPromises()
    if (kind === 'budget') {
        await tab.get('[data-testid="usage-grant-amount"]').setValue('100')
        await tab.get('[data-testid="usage-grant-form"]').trigger('submit')
    } else {
        await tab.get('[data-testid="usage-limits-save"]').trigger('click')
    }
    tab.unmount()
    fail(new Error('Write rejected'))
    await flushPromises()
    await writes.run(99, async () => { throw new Error('Other principal') }).catch(() => undefined)
    failReads(true)
    tab = open(component)
    await flushPromises()
    expect(tab.get(loadSelector).text()).toContain('Load unavailable')
    expect(tab.get(errorSelector).text()).toBe('Write rejected')
    expect(writes.peekError(12)).toBe('Write rejected')
    expect(writes.peekError(99)).toBe('Other principal')
    tab.unmount()
    failReads(false)
    tab = open(component)
    await flushPromises()
    expect(tab.get(errorSelector).text()).toBe('Write rejected')
    expect(writes.peekError(12)).toBeNull()
    tab.unmount()
    tab = open(component)
    await flushPromises()
    expect(tab.find(errorSelector).exists()).toBe(false)
    expect(writes.peekError(99)).toBe('Other principal')
    tab.unmount()
})
