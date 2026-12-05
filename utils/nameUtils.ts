/**
 * Shared utilities for formatting human-readable display names, first names,
 * and avatar initials across staff, admin, customer, and partner portals.
 */

const PLACEHOLDER_NAMES = new Set(['unknown', 'unknown staff', 'staff', 'user']);

function toTitleCaseWord(word: string): string {
    const clean = word.trim();
    if (!clean) return '';
    if (clean.length > 2 && clean === clean.toUpperCase()) {
        return clean.charAt(0) + clean.slice(1).toLowerCase();
    }
    return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Returns true when a name string is missing, looks like an email address,
 * or looks like a raw email local-part / username handle rather than a real name.
 */
export function isLikelyEmailOrHandle(name?: string | null, email?: string | null): boolean {
    const trimmed = (name || '').trim();
    if (!trimmed || PLACEHOLDER_NAMES.has(trimmed.toLowerCase())) return true;
    if (trimmed.includes('@')) return true;

    const hasSpaces = /\s/.test(trimmed);
    if (hasSpaces) return false;

    const emailLocal = (email || '').trim().split('@')[0].toLowerCase();
    if (emailLocal && trimmed.toLowerCase() === emailLocal) return true;

    // Single-token usernames containing digits or handle separators (e.g. john.doe, rohit_sankpal, staff07)
    return /[\d._-]/.test(trimmed);
}

/**
 * Converts a raw email or handle (e.g. "john.doe07@gmail.com" or "rohit_sankpal")
 * into a clean Title-Cased display name ("John Doe" / "Rohit Sankpal").
 */
export function formatFallbackDisplayName(emailOrHandle?: string | null, fallback = 'Team'): string {
    const raw = (emailOrHandle || '').trim();
    if (!raw) return fallback;

    const localPart = raw.includes('@') ? raw.split('@')[0] : raw;
    const tokens = localPart
        .split(/[._-]+/)
        .map(part => part.replace(/\d+$/g, '').replace(/^\d+/g, '').trim())
        .filter(part => part.length > 0 && /[a-zA-Z]/.test(part));

    if (tokens.length === 0) return fallback;
    return tokens.map(toTitleCaseWord).join(' ');
}

/**
 * Extracts a clean, capitalized first name for greetings (e.g. "Good Afternoon, Abhinav.").
 * Falls back gracefully to a cleaned email prefix if the full name is missing or raw.
 */
export function extractFirstName(
    name?: string | null,
    email?: string | null,
    fallback = 'Team'
): string {
    const trimmed = (name || '').trim();

    if (!trimmed || PLACEHOLDER_NAMES.has(trimmed.toLowerCase())) {
        return email ? extractFirstName(formatFallbackDisplayName(email, fallback), null, fallback) : fallback;
    }

    if (trimmed.includes('@')) {
        const formatted = formatFallbackDisplayName(trimmed, fallback);
        return formatted.split(/\s+/)[0] || fallback;
    }

    if (!/\s/.test(trimmed) && isLikelyEmailOrHandle(trimmed, email)) {
        const formatted = formatFallbackDisplayName(trimmed, fallback);
        return formatted.split(/\s+/)[0] || fallback;
    }

    const firstToken = trimmed.split(/\s+/)[0];
    return toTitleCaseWord(firstToken) || fallback;
}

/**
 * Computes up to 2 uppercase avatar initials from a display name or fallback email.
 */
export function computeInitials(name?: string | null, email?: string | null): string {
    const cleanSource = isLikelyEmailOrHandle(name, email)
        ? formatFallbackDisplayName(name && !PLACEHOLDER_NAMES.has(name.trim().toLowerCase()) ? name : email, '')
        : (name || '').trim();

    const words = cleanSource.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
        return `${words[0][0]}${words[1][0]}`.toUpperCase();
    }
    if (words.length === 1) {
        return words[0].slice(0, 2).toUpperCase();
    }

    const emailClean = (email || '').trim().replace(/[^a-zA-Z0-9]/g, '');
    return emailClean.slice(0, 2).toUpperCase() || 'TM';
}
