import { defineStore } from 'pinia'
import { principalWrites } from '../lib/principal-writes'

// Each Pinia instance owns its pending operations. Grants and limits can
// proceed independently, even for the same principal.
export const useGrantWrites = defineStore('usage-grant-writes', () => principalWrites())
export const useLimitWrites = defineStore('usage-limit-writes', () => principalWrites())
