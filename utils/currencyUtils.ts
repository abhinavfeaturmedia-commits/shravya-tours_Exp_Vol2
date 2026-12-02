import { CurrencyCode } from '../types';

/**
 * Default exchange rates relative to 1 INR.
 * Example: 1 INR = 0.012 USD (~83.33 INR per 1 USD).
 */
export const DEFAULT_CURRENCY_RATES: Record<CurrencyCode, number> = {
    INR: 1,
    USD: 0.012,
    AED: 0.044,
    EUR: 0.011,
    GBP: 0.0095,
};

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
    INR: '₹',
    USD: '$',
    AED: 'د.إ',
    EUR: '€',
    GBP: '£',
};

/** ASCII-safe prefixes for jsPDF templates where non-ASCII glyphs (₹, د.إ) are unsupported. */
export const PDF_CURRENCY_PREFIXES: Record<string, string> = {
    INR: 'Rs. ',
    USD: '$',
    AED: 'AED ',
    EUR: 'EUR ',
    GBP: 'GBP ',
};

export type CurrencyRateMap = Partial<Record<CurrencyCode, number>>;

export function getExchangeRate(currency: CurrencyCode, customRates?: CurrencyRateMap): number {
    if (currency === 'INR') return 1;
    const custom = customRates?.[currency];
    if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) {
        return custom;
    }
    return DEFAULT_CURRENCY_RATES[currency] || 1;
}

/**
 * Converts an INR amount into the selected display currency.
 * Preserves 2 decimals for foreign currencies so small item prices don't collapse to $0.
 */
export function convertFromINR(
    amountInINR: number | string,
    targetCurrency: CurrencyCode = 'INR',
    customRates?: CurrencyRateMap
): number {
    const num = Number(amountInINR);
    const safeAmount = Number.isFinite(num) ? num : 0;
    if (targetCurrency === 'INR') return Math.round(safeAmount * 100) / 100;
    const rate = getExchangeRate(targetCurrency, customRates);
    return Math.round(safeAmount * rate * 100) / 100;
}

/**
 * Converts a foreign-currency amount (e.g., from a DMC quotation) into INR.
 */
export function convertToINR(
    amount: number | string,
    sourceCurrency: string = 'INR',
    customRates?: CurrencyRateMap
): number {
    const num = Number(amount);
    const safeAmount = Number.isFinite(num) ? num : 0;
    const upper = String(sourceCurrency || 'INR').toUpperCase() as CurrencyCode;
    if (upper === 'INR') return Math.round(safeAmount);
    const rateFromInr = getExchangeRate(upper, customRates);
    if (rateFromInr > 0 && rateFromInr !== 1) {
        return Math.round(safeAmount / rateFromInr);
    }
    // Fallback approximations for non-display currencies like THB/SGD
    const extraToInr: Record<string, number> = {
        THB: 2.5,
        SGD: 63,
        MYR: 19,
        CHF: 96,
        AUD: 55,
    };
    return Math.round(safeAmount * (extraToInr[upper] || 1));
}

export function formatCurrencyAmount(
    amountInINR: number | string,
    currency: CurrencyCode = 'INR',
    customRates?: CurrencyRateMap,
    opts?: { roundToInt?: boolean }
): string {
    const converted = convertFromINR(amountInINR, currency, customRates);
    const symbol = CURRENCY_SYMBOLS[currency] || '₹';
    if (currency === 'INR') {
        const rounded = Math.round(converted);
        return `${symbol}${rounded.toLocaleString('en-IN')}`;
    }
    if (opts?.roundToInt) {
        return `${symbol}${Math.round(converted).toLocaleString('en-US')}`;
    }
    const isWhole = Math.abs(converted - Math.round(converted)) < 0.005;
    return `${symbol}${converted.toLocaleString('en-US', {
        minimumFractionDigits: isWhole ? 0 : 2,
        maximumFractionDigits: 2,
    })}`;
}

export function formatPdfCurrencyAmount(
    amountInINR: number | string,
    currency: string = 'INR',
    customRates?: CurrencyRateMap
): string {
    const upper = (String(currency || 'INR').toUpperCase() as CurrencyCode);
    const converted = convertFromINR(amountInINR, upper in DEFAULT_CURRENCY_RATES ? upper : 'INR', customRates);
    const prefix = PDF_CURRENCY_PREFIXES[upper] || PDF_CURRENCY_PREFIXES.INR;
    if (upper === 'INR' || !(upper in DEFAULT_CURRENCY_RATES)) {
        return `${prefix}${Math.round(converted).toLocaleString('en-IN')}`;
    }
    const isWhole = Math.abs(converted - Math.round(converted)) < 0.005;
    return `${prefix}${converted.toLocaleString('en-US', {
        minimumFractionDigits: isWhole ? 0 : 2,
        maximumFractionDigits: 2,
    })}`;
}
