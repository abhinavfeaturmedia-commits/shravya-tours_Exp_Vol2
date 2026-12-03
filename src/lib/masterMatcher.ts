/**
 * Master Catalog Matching Helpers for Imported Supplier / DMC Proposals
 * Links extracted locations, hotels, activities, transport, room types, and meal plans
 * to agency Master records without false-positive substring collisions.
 */

import {
  MasterActivity,
  MasterHotel,
  MasterLocation,
  MasterMealPlan,
  MasterRoomType,
  MasterTransport,
} from '../../types';

const LOCATION_ALIASES: Record<string, string[]> = {
  kochi: ['cochin', 'ernakulam'],
  thiruvananthapuram: ['trivandrum'],
  mumbai: ['bombay'],
  kolkata: ['calcutta'],
  chennai: ['madras'],
  varanasi: ['banaras', 'benares', 'kashi'],
  bengaluru: ['bangalore'],
  gurugram: ['gurgaon'],
  alleppey: ['alappuzha'],
  'leh ladakh': ['leh', 'ladakh'],
  andaman: ['andaman & nicobar', 'andamans', 'port blair'],
  'united arab emirates': ['uae'],
  kashmir: ['jammu & kashmir', 'jammu and kashmir'],
};

const HOTEL_STOPWORDS = new Set([
  'hotel', 'hotels', 'resort', 'resorts', 'the', 'palace', 'inn', 'retreat',
  'suites', 'suite', 'lodge', 'camp', 'villa', 'villas', 'houseboat', 'stay',
  'by', 'and', 'at', 'in', 'or', 'similar', 'equivalent', 'check', 'checkin',
  'check-in', 'overnight', 'star', 'deluxe', 'super', 'luxury', 'standard',
]);

const GENERIC_ACTIVITY_WORDS = new Set([
  'visit', 'tour', 'excursion', 'sightseeing', 'day', 'trip', 'local', 'full',
  'half', 'morning', 'evening', 'sunset', 'sunrise', 'enjoy', 'explore', 'the',
  'and', 'at', 'in', 'to', 'of', 'with', 'for', 'ride', 'drive',
]);

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const cleanLocationInput = (raw: string): string =>
  (raw || '')
    .replace(/\(\s*\d+\s*N(?:ights?)?\s*\)/gi, '')
    .replace(/^(?:arrival\s+in|depart(?:ure)?\s+from|overnight\s+(?:at|in)|stay\s+(?:at|in))\s+/i, '')
    .replace(/[,|/]+$/g, '')
    .trim();

function expandLocationAliases(nameLower: string): string[] {
  const variants = new Set([nameLower]);
  Object.entries(LOCATION_ALIASES).forEach(([canonical, aliases]) => {
    if (nameLower === canonical || aliases.includes(nameLower)) {
      variants.add(canonical);
      aliases.forEach(a => variants.add(a));
    }
  });
  return Array.from(variants);
}

export interface LocationMatchResult {
  locationId: string;
  matchedName: string;
  isMatched: boolean;
  cleanQuery: string;
}

/**
 * Matches a city/destination name against MasterLocation using priority scoring:
 * exact match > word-boundary containment (longest match wins) > alias match.
 */
export function matchMasterLocation(
  rawName: string,
  masterLocations: MasterLocation[] = []
): LocationMatchResult {
  const cleanQuery = cleanLocationInput(rawName);
  if (!cleanQuery) {
    return { locationId: '', matchedName: '', isMatched: false, cleanQuery: '' };
  }

  const lowerQuery = cleanQuery.toLowerCase();
  const activeLocs = (masterLocations || []).filter(l => l && l.status !== 'Inactive');

  let bestLoc: MasterLocation | null = null;
  let bestScore = 0;

  for (const loc of activeLocs) {
    if (!loc?.name && !loc?.id) continue;
    if (String(loc.id).toLowerCase() === lowerQuery) {
      return { locationId: String(loc.id), matchedName: loc.name, isMatched: true, cleanQuery };
    }

    const locName = (loc.name || '').trim();
    const lowerLoc = locName.toLowerCase();
    if (!lowerLoc) continue;

    const queryVariants = expandLocationAliases(lowerQuery);
    for (const qv of queryVariants) {
      if (lowerLoc === qv) {
        return { locationId: String(loc.id), matchedName: locName, isMatched: true, cleanQuery };
      }

      const locBoundary = new RegExp(`\\b${escapeRegex(lowerLoc)}\\b`, 'i');
      const qBoundary = new RegExp(`\\b${escapeRegex(qv)}\\b`, 'i');

      if (locBoundary.test(qv) || qBoundary.test(lowerLoc)) {
        const specificityBonus = Math.min(20, lowerLoc.length);
        const exactVariantPenalty = qv === lowerQuery ? 0 : -5;
        const score = 70 + specificityBonus + exactVariantPenalty;
        if (score > bestScore) {
          bestScore = score;
          bestLoc = loc;
        }
      }
    }
  }

  if (bestLoc) {
    return {
      locationId: String(bestLoc.id),
      matchedName: bestLoc.name,
      isMatched: true,
      cleanQuery,
    };
  }

  return { locationId: '', matchedName: cleanQuery, isMatched: false, cleanQuery };
}

function tokenize(text: string, stopWords: Set<string>): string[] {
  return text
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !stopWords.has(t));
}

function scoreTokenSimilarity(
  queryTokens: string[],
  candidateTokens: string[],
  queryNorm: string,
  candidateNorm: string
): number {
  if (!queryTokens.length || !candidateTokens.length) return 0;
  if (queryNorm === candidateNorm) return 100;

  const qSet = new Set(queryTokens);
  const cSet = new Set(candidateTokens);
  let overlap = 0;
  qSet.forEach(tok => {
    if (cSet.has(tok)) overlap++;
  });
  if (overlap === 0) return 0;

  const precision = overlap / qSet.size;
  const recall = overlap / cSet.size;
  const f1 = (2 * precision * recall) / (precision + recall);
  let score = Math.round(f1 * 90);

  if (queryNorm.includes(candidateNorm) || candidateNorm.includes(queryNorm)) {
    score = Math.max(score, 82);
  }
  return score;
}

function locationMatchesHint(
  recordLocationId: string | undefined,
  address: string | undefined,
  cityHint: string | undefined,
  masterLocations: MasterLocation[]
): boolean {
  if (!cityHint) return false;
  const loc = masterLocations.find(l => String(l.id) === String(recordLocationId));
  const locText = `${loc?.name || ''} ${address || ''}`.toLowerCase();
  return locText.includes(cityHint.toLowerCase());
}

/**
 * Matches a hotel string (including "Hotel A / Hotel B" alternatives) against MasterHotel.
 */
export function matchMasterHotel(
  rawHotelTitle: string,
  cityHint: string | undefined,
  masterHotels: MasterHotel[] = [],
  masterLocations: MasterLocation[] = []
): MasterHotel | null {
  if (!rawHotelTitle || !masterHotels.length) return null;
  const active = masterHotels.filter(h => h && h.status !== 'Inactive');
  if (!active.length) return null;

  const cleanedTitle = rawHotelTitle
    .replace(/^(?:check[-\s]?in\s+(?:at|to)|overnight\s+(?:stay\s+)?(?:at|in)|stay\s+(?:at|in))\s+/i, '')
    .replace(/\b(?:or\s+similar|\/\s*similar|equivalent)\b/gi, '')
    .trim();

  const candidates = cleanedTitle.split(/\s*[\/|]\s*|\s+or\s+/i).map(c => c.trim()).filter(c => c.length >= 3);
  if (candidates.length === 0) candidates.push(cleanedTitle);

  let bestHotel: MasterHotel | null = null;
  let bestScore = 0;

  for (const cand of candidates) {
    const qTokens = tokenize(cand, HOTEL_STOPWORDS);
    const qNorm = qTokens.join(' ');
    if (!qNorm) continue;

    for (const h of active) {
      const hTokens = tokenize(h.name, HOTEL_STOPWORDS);
      const hNorm = hTokens.join(' ');
      if (!hNorm) continue;

      let score = scoreTokenSimilarity(qTokens, hTokens, qNorm, hNorm);
      if (score >= 55 && locationMatchesHint(h.locationId, h.address, cityHint, masterLocations)) {
        score += 12;
      }

      if (score >= 76 && score > bestScore) {
        bestScore = score;
        bestHotel = h;
      }
    }
  }

  return bestHotel;
}

/**
 * Matches an extracted sightseeing/activity title against MasterActivity.
 */
export function matchMasterActivity(
  rawTitle: string,
  cityHint: string | undefined,
  masterActivities: MasterActivity[] = [],
  masterLocations: MasterLocation[] = []
): MasterActivity | null {
  if (!rawTitle || !masterActivities.length) return null;
  const active = masterActivities.filter(a => a && a.status !== 'Inactive');
  if (!active.length) return null;

  const qTokens = tokenize(rawTitle, GENERIC_ACTIVITY_WORDS);
  const qNorm = qTokens.join(' ');
  if (!qNorm) return null;

  let bestAct: MasterActivity | null = null;
  let bestScore = 0;

  for (const act of active) {
    const aTokens = tokenize(act.name, GENERIC_ACTIVITY_WORDS);
    const aNorm = aTokens.join(' ');
    if (!aNorm) continue;

    let score = scoreTokenSimilarity(qTokens, aTokens, qNorm, aNorm);
    if (score >= 55 && locationMatchesHint(act.locationId, '', cityHint, masterLocations)) {
      score += 12;
    }

    if (score >= 78 && score > bestScore) {
      bestScore = score;
      bestAct = act;
    }
  }

  return bestAct;
}

/**
 * Matches an extracted vehicle/transport label against MasterTransport.
 */
export function matchMasterTransport(
  vehicleOrTitle: string,
  masterTransports: MasterTransport[] = []
): MasterTransport | null {
  if (!vehicleOrTitle || !masterTransports.length) return null;
  const active = masterTransports.filter(t => t && t.status !== 'Inactive');
  if (!active.length) return null;

  const lower = vehicleOrTitle.toLowerCase();
  const stop = new Set(['private', 'dedicated', 'ac', 'a/c', 'vehicle', 'cab', 'car', 'chauffeur', 'transfer', 'transfers']);
  const qTokens = tokenize(vehicleOrTitle, stop);
  const qNorm = qTokens.join(' ');

  let best: MasterTransport | null = null;
  let bestScore = 0;

  for (const t of active) {
    const tNameLower = (t.name || '').toLowerCase();
    const tTypeLower = (t.type || '').toLowerCase();
    const tTokens = tokenize(`${t.name} ${t.type}`, stop);
    const tNorm = tTokens.join(' ');

    let score = scoreTokenSimilarity(qTokens, tTokens, qNorm, tNorm);
    if (tNameLower && (lower.includes(tNameLower) || tNameLower.includes(lower))) {
      score = Math.max(score, 85);
    } else if (tTypeLower && new RegExp(`\\b${escapeRegex(tTypeLower)}\\b`, 'i').test(lower)) {
      score = Math.max(score, 74);
    }

    if (score >= 72 && score > bestScore) {
      bestScore = score;
      best = t;
    }
  }

  return best;
}

/**
 * Matches a room category string (e.g. "Deluxe Room", "Super Deluxe") to MasterRoomType.
 */
export function matchMasterRoomType(
  rawRoomType: string | undefined,
  masterRoomTypes: MasterRoomType[] = []
): MasterRoomType | null {
  const active = (masterRoomTypes || []).filter(r => r && r.status !== 'Inactive');
  if (!active.length) return null;
  if (rawRoomType) {
    const clean = rawRoomType.replace(/\broom\b/gi, '').trim().toLowerCase();
    const exact = active.find(r => r.name.toLowerCase() === rawRoomType.toLowerCase() || r.name.toLowerCase().replace(/\broom\b/gi, '').trim() === clean);
    if (exact) return exact;
    const partial = active.find(r => r.name.toLowerCase().includes(clean) || clean.includes(r.name.toLowerCase()));
    if (partial) return partial;
  }
  return active.find(r => r.name.toLowerCase().includes('deluxe')) || active[0] || null;
}

/**
 * Matches a meal plan code or description (e.g. "MAPAI", "Breakfast & Dinner") to MasterMealPlan.
 */
export function matchMasterMealPlan(
  rawMealPlan: string | undefined,
  masterMealPlans: MasterMealPlan[] = []
): MasterMealPlan | null {
  const active = (masterMealPlans || []).filter(m => m && m.status !== 'Inactive');
  if (!active.length || !rawMealPlan) return null;
  const upper = rawMealPlan.trim().toUpperCase();
  return (
    active.find(m => m.code === upper) ||
    active.find(m => upper.startsWith(m.code)) ||
    active.find(m => m.name.toLowerCase().includes(rawMealPlan.toLowerCase())) ||
    null
  );
}
