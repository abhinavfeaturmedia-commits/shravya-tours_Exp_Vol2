/**
 * Shared parser, formatter, and safe editor helpers for guest `preferences` /
 * `travel_preferences` values across Leads, Customers, Itinerary Builder, and Support Inbox.
 *
 * Stored values can be:
 * - Plain human text (manual staff notes, WhatsApp parser summaries, contact inquiries)
 * - Self-Service Trip Form JSON (`hotelPreference`, `mealPlan`, `foodPreference`, ...)
 * - AI Trip Planner chatbot JSON (`initialDestination`, `channel`, `tripCreditUnlocked`, ...)
 * - Customer Portal JSON (`destinations`, `dietary`, `budget`, `hotelType`)
 * - Legacy wrapped notes (`{ note: "..." }`)
 */

export type PreferenceIconKey =
  | 'hotel'
  | 'meal'
  | 'food'
  | 'room'
  | 'vehicle'
  | 'pace'
  | 'route'
  | 'location'
  | 'transit'
  | 'child'
  | 'coupon'
  | 'sparkles'
  | 'info';

export interface PreferenceEntry {
  key: string;
  label: string;
  value: string;
  iconKey: PreferenceIconKey;
  spanFull?: boolean;
}

export interface PreferenceNoteBlock {
  key: string;
  label: string;
  text: string;
  tone: 'amber' | 'default';
}

export interface ParsedGuestPreferences {
  mode: 'empty' | 'text' | 'structured';
  sourceLabel?: string;
  submittedAtLabel?: string;
  entries: PreferenceEntry[];
  notes: PreferenceNoteBlock[];
  rawText: string;
}

interface FieldDescriptor {
  label: string;
  iconKey: PreferenceIconKey;
  spanFull?: boolean;
}

const KNOWN_FIELD_DESCRIPTORS: Record<string, FieldDescriptor> = {
  hotelPreference: { label: 'Hotel Category', iconKey: 'hotel' },
  hotelType: { label: 'Hotel Style', iconKey: 'hotel' },
  mealPlan: { label: 'Meal Plan', iconKey: 'meal' },
  foodPreference: { label: 'Dietary', iconKey: 'food' },
  dietary: { label: 'Dietary', iconKey: 'food' },
  vehicleType: { label: 'Vehicle', iconKey: 'vehicle' },
  sightseeingPace: { label: 'Sightseeing Pace', iconKey: 'pace' },
  transportationMode: { label: 'Travel Mode', iconKey: 'route', spanFull: true },
  pickupDropLocation: { label: 'Pickup & Drop', iconKey: 'location', spanFull: true },
  flightTrainDetails: { label: 'Flight / Train', iconKey: 'transit', spanFull: true },
  childrenAges: { label: 'Children Ages', iconKey: 'child' },
  couponCode: { label: 'Coupon Applied', iconKey: 'coupon' },
  initialDestination: { label: 'Initial Destination', iconKey: 'location' },
  destinations: { label: 'Preferred Destinations', iconKey: 'location', spanFull: true },
  budget: { label: 'Budget Tier', iconKey: 'sparkles' },
  tripCreditUnlocked: { label: 'Trip Credit', iconKey: 'coupon' },
  accommodation: { label: 'Accommodation', iconKey: 'hotel' },
  flight: { label: 'Flight Seating', iconKey: 'transit' },
};

const ORDERED_FIELD_KEYS = [
  'hotelPreference',
  'hotelType',
  'mealPlan',
  'foodPreference',
  'dietary',
  'rooms',
  'vehicleType',
  'sightseeingPace',
  'budget',
  'initialDestination',
  'destinations',
  'transportationMode',
  'pickupDropLocation',
  'flightTrainDetails',
  'childrenAges',
  'couponCode',
  'tripCreditUnlocked',
  'accommodation',
  'flight',
];

const NOTE_FIELD_META: Record<string, { label: string; tone: 'amber' | 'default' }> = {
  specialRequirements: { label: 'Special Requirements', tone: 'amber' },
  additionalNotes: { label: 'Additional Notes', tone: 'default' },
  note: { label: 'Guest Note', tone: 'default' },
  notes: { label: 'Guest Notes', tone: 'default' },
  remarks: { label: 'Remarks', tone: 'default' },
  message: { label: 'Message', tone: 'default' },
};

const IGNORED_INTERNAL_KEYS = new Set(['sessionId', 'session_id']);
const METADATA_KEYS = new Set(['submittedVia', 'channel', 'submittedAt']);

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Safely parses a JSON object from raw string or object, supporting up to 2 layers
 * of JSON encoding without throwing.
 */
export function parsePreferenceObject(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (isPlainObject(raw)) return raw;
  if (typeof raw !== 'string') return null;

  let current: unknown = raw.trim();
  if (!current) return null;

  for (let depth = 0; depth < 2; depth += 1) {
    if (typeof current !== 'string') break;
    const trimmed = current.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('"')) break;
    try {
      current = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  return isPlainObject(current) ? current : null;
}

function formatReadableTimestamp(rawValue: unknown): string | undefined {
  if (typeof rawValue !== 'string' || !rawValue.trim()) return undefined;
  const parsed = new Date(rawValue);
  if (!Number.isFinite(parsed.getTime())) return undefined;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}

function humanizeKeyLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatScalarValue(key: string, val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    if (key === 'tripCreditUnlocked') {
      return `₹${val.toLocaleString('en-IN')}`;
    }
    return String(val);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    if ((key.endsWith('At') || key.endsWith('Date')) && /^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return formatReadableTimestamp(trimmed) || trimmed;
    }
    return trimmed;
  }
  if (Array.isArray(val)) {
    const cleanItems = val
      .map((item) => (typeof item === 'string' || typeof item === 'number' ? String(item).trim() : ''))
      .filter(Boolean);
    return cleanItems.join(', ');
  }
  if (isPlainObject(val)) {
    const nested = Object.entries(val)
      .map(([k, v]) => {
        const formatted = formatScalarValue(k, v);
        return formatted ? `${humanizeKeyLabel(k)}: ${formatted}` : '';
      })
      .filter(Boolean);
    return nested.join(', ');
  }
  return '';
}

function formatRoomsCombination(obj: Record<string, unknown>): PreferenceEntry | null {
  const rawCount = obj.roomsCount;
  const rawType = typeof obj.roomType === 'string' ? obj.roomType.trim() : '';

  const countNum = Number(rawCount);
  const hasValidCount = rawCount !== null && rawCount !== undefined && String(rawCount).trim() !== '' && Number.isFinite(countNum) && countNum > 0;
  const countText = hasValidCount ? `${countNum} ${countNum === 1 ? 'Room' : 'Rooms'}` : '';

  if (countText && rawType) {
    return {
      key: 'rooms',
      label: 'Rooms & Bed',
      value: `${countText} · ${rawType}`,
      iconKey: 'room',
    };
  }
  if (countText) {
    return {
      key: 'rooms',
      label: 'Rooms',
      value: countText,
      iconKey: 'room',
    };
  }
  if (rawType) {
    return {
      key: 'roomType',
      label: 'Room Type',
      value: rawType,
      iconKey: 'room',
    };
  }
  return null;
}

/**
 * Parses raw lead/customer preferences into structured display items and note blocks.
 */
export function parseGuestPreferences(raw: unknown): ParsedGuestPreferences {
  if (raw === null || raw === undefined) {
    return { mode: 'empty', entries: [], notes: [], rawText: '' };
  }

  const rawText = typeof raw === 'string' ? raw.trim() : '';
  if (typeof raw === 'string' && !rawText) {
    return { mode: 'empty', entries: [], notes: [], rawText: '' };
  }

  const obj = parsePreferenceObject(raw);
  if (!obj) {
    return {
      mode: rawText ? 'text' : 'empty',
      entries: [],
      notes: rawText ? [{ key: 'note', label: 'Notes', text: rawText, tone: 'default' }] : [],
      rawText,
    };
  }

  // If the object is solely a simple wrapped note like `{ note: "..." }`, treat as plain text
  const nonEmptyKeys = Object.keys(obj).filter((k) => formatScalarValue(k, obj[k]) !== '');
  if (nonEmptyKeys.length === 1 && (nonEmptyKeys[0] === 'note' || nonEmptyKeys[0] === 'notes')) {
    const singleText = formatScalarValue(nonEmptyKeys[0], obj[nonEmptyKeys[0]]);
    return {
      mode: 'text',
      entries: [],
      notes: [{ key: nonEmptyKeys[0], label: 'Guest Note', text: singleText, tone: 'default' }],
      rawText: singleText,
    };
  }

  const sourceRaw = typeof obj.submittedVia === 'string' && obj.submittedVia.trim()
    ? obj.submittedVia.trim()
    : typeof obj.channel === 'string' && obj.channel.trim()
      ? obj.channel.trim()
      : undefined;

  const sourceLabel = sourceRaw === 'Customer Self-Service Trip Form'
    ? 'Self-Service Trip Form'
    : sourceRaw;

  const submittedAtLabel = formatReadableTimestamp(obj.submittedAt);

  const entries: PreferenceEntry[] = [];
  const consumed = new Set<string>(['roomsCount', 'roomType']);

  const roomsEntry = formatRoomsCombination(obj);

  // Add known keys in consistent reading order
  for (const orderedKey of ORDERED_FIELD_KEYS) {
    if (orderedKey === 'rooms') {
      if (roomsEntry) entries.push(roomsEntry);
      continue;
    }
    if (!Object.hasOwn(obj, orderedKey)) continue;
    consumed.add(orderedKey);

    const formattedValue = formatScalarValue(orderedKey, obj[orderedKey]);
    if (!formattedValue) continue;

    // Customer Portal uses 'None' as default dietary placeholder when unset
    if (orderedKey === 'dietary' && formattedValue.toLowerCase() === 'none' && 'hotelType' in obj) {
      continue;
    }

    const descriptor = KNOWN_FIELD_DESCRIPTORS[orderedKey];
    entries.push({
      key: orderedKey,
      label: descriptor.label,
      value: formattedValue,
      iconKey: descriptor.iconKey,
      spanFull: descriptor.spanFull || formattedValue.length > 30,
    });
  }

  // Extract dedicated note blocks
  const notes: PreferenceNoteBlock[] = [];
  for (const [noteKey, meta] of Object.entries(NOTE_FIELD_META)) {
    consumed.add(noteKey);
    const formatted = formatScalarValue(noteKey, obj[noteKey]);
    if (formatted) {
      notes.push({
        key: noteKey,
        label: meta.label,
        text: formatted,
        tone: meta.tone,
      });
    }
  }

  // Handle any unknown future keys cleanly
  for (const [key, val] of Object.entries(obj)) {
    if (consumed.has(key) || IGNORED_INTERNAL_KEYS.has(key) || METADATA_KEYS.has(key)) {
      continue;
    }
    const formatted = formatScalarValue(key, val);
    if (!formatted) continue;
    entries.push({
      key,
      label: humanizeKeyLabel(key),
      value: formatted,
      iconKey: 'info',
      spanFull: formatted.length > 30,
    });
  }

  return {
    mode: 'structured',
    sourceLabel,
    submittedAtLabel,
    entries,
    notes,
    rawText: rawText || JSON.stringify(obj),
  };
}

/**
 * Formats preferences into concise human-readable text for AI prompts or single-line previews.
 */
export function formatPreferencesAsPlainText(raw: unknown): string {
  const parsed = parseGuestPreferences(raw);
  if (parsed.mode === 'empty') return '';
  if (parsed.mode === 'text') return parsed.rawText;

  const parts = parsed.entries.map((entry) => `${entry.label}: ${entry.value}`);
  for (const note of parsed.notes) {
    parts.push(`${note.label}: ${note.text}`);
  }
  return parts.join(' | ');
}

/**
 * Returns true if the value represents structured JSON preferences with non-note fields.
 */
export function hasStructuredPreferences(raw: unknown): boolean {
  const parsed = parseGuestPreferences(raw);
  return parsed.mode === 'structured' && (parsed.entries.length > 0 || Boolean(parsed.sourceLabel));
}

/**
 * Extracts only the human-editable free-text note from preferences so Edit Lead
 * never exposes raw JSON strings in a textarea.
 */
export function extractEditablePreferenceNote(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const obj = parsePreferenceObject(raw);
  if (!obj) {
    return typeof raw === 'string' ? raw : '';
  }

  const candidate = obj.additionalNotes ?? obj.note ?? obj.notes ?? obj.remarks ?? obj.message ?? '';
  return typeof candidate === 'string' ? candidate : '';
}

/**
 * Merges a newly edited plain-text note back into existing preferences without
 * erasing structured Trip Form / AI Trip Planner fields.
 */
export function mergePreferenceNote(existingRaw: unknown, nextNoteText: string): string {
  const existingObj = parsePreferenceObject(existingRaw);
  if (!existingObj) {
    return nextNoteText;
  }

  const updated: Record<string, unknown> = { ...existingObj };
  const isTripFormShape =
    'additionalNotes' in existingObj ||
    'hotelPreference' in existingObj ||
    'mealPlan' in existingObj ||
    'submittedVia' in existingObj;

  if (isTripFormShape) {
    updated.additionalNotes = nextNoteText;
  } else {
    updated.note = nextNoteText;
  }

  return JSON.stringify(updated);
}

/**
 * Returns compact label-value pairs (plus special requirements if present) for
 * read-only preview chips inside the Edit Lead modal.
 */
export function getStructuredPreferenceChips(raw: unknown): Array<{ label: string; value: string }> {
  const parsed = parseGuestPreferences(raw);
  if (parsed.mode !== 'structured') return [];

  const chips = parsed.entries.map((e) => ({ label: e.label, value: e.value }));
  for (const note of parsed.notes) {
    if (note.key === 'specialRequirements') {
      chips.push({ label: note.label, value: note.text });
    }
  }
  return chips;
}
