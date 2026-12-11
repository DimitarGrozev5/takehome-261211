export const CURRENCIES = ['USD', 'EUR', 'GBP'] as const
export type Currency = typeof CURRENCIES[number]
