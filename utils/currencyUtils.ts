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

const CURRENCY_ALIASES: Record<string, string> = {
    '₹': 'INR',
    'RS': 'INR',
    'RS.': 'INR',
    'RUPEE': 'INR',
    'RUPEES': 'INR',
    '$': 'USD',
    'US$': 'USD',
    '€': 'EUR',
    '£': 'GBP',
    'د.إ': 'AED',
    'DHS': 'AED',
    'DIRHAM': 'AED',
};

/** Approximate fallback INR rates for common DMC quotation currencies not in display CurrencyCode. */
export const EXTRA_CURRENCY_TO_INR: Record<string, number> = {
    THB: 2.5,
    SGD: 63,
    MYR: 19.5,
    CHF: 96,
    AUD: 55,
    CAD: 61,
    NZD: 50,
    HKD: 10.8,
    JPY: 0.56,
    IDR: 0.0053,
    VND: 0.0034,
    LKR: 0.28,
    TRY: 2.45,
    AZN: 49.5,
    GEL: 30.5,
    KZT: 0.17,
    UZS: 0.0066,
    QAR: 23.2,
    OMR: 220,
    SAR: 22.5,
    BHD: 224,
    KWD: 275,
    MVR: 5.5,
    MUR: 1.82,
    EGP: 1.7,
    NPR: 0.625,
    BTN: 1,
    ZAR: 4.6,
    KRW: 0.06,
};

/** Normalize currency symbol or lowercase label into an uppercase ISO-like code. */
export function normalizeCurrencyCode(raw?: string): string {
    const trimmed = String(raw || 'INR').trim().toUpperCase();
    return CURRENCY_ALIASES[trimmed] || trimmed || 'INR';
}

/**
 * Resolve how many INR equal 1 unit of sourceCurrency, and whether the rate is known or approximate.
 */
export function getInrRateForCurrency(
    sourceCurrency: string = 'INR',
    customRates?: CurrencyRateMap
): { code: string; rateToInr: number; isKnown: boolean; isApproximateFallback: boolean } {
    const code = normalizeCurrencyCode(sourceCurrency);
    if (code === 'INR') {
        return { code, rateToInr: 1, isKnown: true, isApproximateFallback: false };
    }
    if (code in DEFAULT_CURRENCY_RATES) {
        const rateFromInr = getExchangeRate(code as CurrencyCode, customRates);
        if (rateFromInr > 0) {
            return {
                code,
                rateToInr: Number((1 / rateFromInr).toFixed(4)),
                isKnown: true,
                isApproximateFallback: false,
            };
        }
    }
    if (code in EXTRA_CURRENCY_TO_INR) {
        return {
            code,
            rateToInr: EXTRA_CURRENCY_TO_INR[code],
            isKnown: true,
            isApproximateFallback: true,
        };
    }
    return { code, rateToInr: 1, isKnown: false, isApproximateFallback: true };
}

/**
 * Converts a foreign-currency amount (e.g., from a DMC quotation) into INR.
 * Uses explicitRateToInr if provided (> 0), otherwise falls back to configured/known FX tables.
 */
export function convertToINR(
    amount: number | string,
    sourceCurrency: string = 'INR',
    customRates?: CurrencyRateMap,
    explicitRateToInr?: number
): number {
    const num = Number(amount);
    const safeAmount = Number.isFinite(num) ? num : 0;
    if (typeof explicitRateToInr === 'number' && Number.isFinite(explicitRateToInr) && explicitRateToInr > 0) {
        return Math.round(safeAmount * explicitRateToInr);
    }
    const resolved = getInrRateForCurrency(sourceCurrency, customRates);
    return Math.round(safeAmount * resolved.rateToInr);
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
