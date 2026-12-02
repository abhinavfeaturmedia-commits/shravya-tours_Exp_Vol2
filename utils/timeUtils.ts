/**
 * Shared time parsing and normalization helpers for itineraries.
 * Normalizes mixed 12h/24h strings (e.g. "9:30 AM", "09:30 hrs", "14:00") into 24-hour "HH:mm".
 */

/**
 * Parse a time string into minutes since midnight for deterministic sorting.
 * Returns null when the input does not match a recognizable time pattern.
 */
export function parseTimeToMinutes(timeStr?: string | null): number {
    if (!timeStr) return 9999;
    const raw = String(timeStr).trim().toLowerCase();
    if (!raw) return 9999;

    // 12-hour format: 9:30 AM, 02:15 pm, 2pm
    const ampmMatch = raw.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
    if (ampmMatch) {
        let hour = parseInt(ampmMatch[1], 10);
        const minute = parseInt(ampmMatch[2] || '0', 10);
        const period = ampmMatch[3];
        if (Number.isNaN(hour) || Number.isNaN(minute) || hour > 12 || minute > 59) return 9999;
        if (period === 'pm' && hour < 12) hour += 12;
        if (period === 'am' && hour === 12) hour = 0;
        return hour * 60 + minute;
    }

    // 24-hour format: 09:30, 14:15, 09:30 hrs
    const match24 = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (match24) {
        const hour = parseInt(match24[1], 10);
        const minute = parseInt(match24[2], 10);
        return hour * 60 + minute;
    }

    // Named buckets fallback for vague AI/PDF outputs
    if (raw.includes('early morning') || raw.includes('dawn')) return 6 * 60;
    if (raw.includes('morning')) return 9 * 60;
    if (raw.includes('noon') || raw.includes('lunch')) return 12 * 60 + 30;
    if (raw.includes('afternoon')) return 14 * 60 + 30;
    if (raw.includes('sunset') || raw.includes('evening')) return 17 * 60 + 30;
    if (raw.includes('dinner') || raw.includes('night')) return 20 * 60;

    return 9999;
}

/**
 * Normalize any recognizable time string into "HH:mm" (24-hour).
 * Falls back to empty string or default when invalid.
 */
export function normalizeTimeTo24h(timeStr?: string | null, fallback = ''): string {
    const mins = parseTimeToMinutes(timeStr);
    if (mins >= 9999) return fallback;
    const clamped = Math.max(0, Math.min(23 * 60 + 59, mins));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
