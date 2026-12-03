import { FollowUp, Lead, Package, StaffMember } from '../../../types';
import { normalisePhoneLast10 } from '../../../utils/phoneUtils';

export const LEAD_STAGES = ['New', 'Warm', 'Hot', 'Offer Sent', 'Converted', 'Cold'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export type LeadOwnerFilter = 'all' | 'mine' | 'unassigned' | string;
export type LeadUrgencyFilter = 'all' | 'overdue' | 'today' | 'high_value' | 'no_followup';
export type LeadsViewMode = 'list' | 'board';
export type LeadSortField = 'name' | 'destination' | 'potentialValue' | 'addedOn' | 'nextFollowUp' | 'startDate';

export const STAGE_VISUAL_META: Record<
  LeadStage,
  {
    pillBg: string;
    pillText: string;
    accentBorder: string;
    barBg: string;
    cardRing: string;
  }
> = {
  New: {
    pillBg: 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800',
    pillText: 'text-blue-700 dark:text-blue-300',
    accentBorder: 'border-l-blue-500',
    barBg: 'bg-blue-500',
    cardRing: 'ring-blue-500/30',
  },
  Warm: {
    pillBg: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    pillText: 'text-amber-700 dark:text-amber-300',
    accentBorder: 'border-l-amber-500',
    barBg: 'bg-amber-500',
    cardRing: 'ring-amber-500/30',
  },
  Hot: {
    pillBg: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800',
    pillText: 'text-rose-700 dark:text-rose-300',
    accentBorder: 'border-l-rose-500',
    barBg: 'bg-rose-500',
    cardRing: 'ring-rose-500/30',
  },
  'Offer Sent': {
    pillBg: 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800',
    pillText: 'text-purple-700 dark:text-purple-300',
    accentBorder: 'border-l-purple-500',
    barBg: 'bg-purple-500',
    cardRing: 'ring-purple-500/30',
  },
  Converted: {
    pillBg: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    pillText: 'text-emerald-700 dark:text-emerald-300',
    accentBorder: 'border-l-emerald-500',
    barBg: 'bg-emerald-500',
    cardRing: 'ring-emerald-500/30',
  },
  Cold: {
    pillBg: 'bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700',
    pillText: 'text-slate-600 dark:text-slate-300',
    accentBorder: 'border-l-slate-400',
    barBg: 'bg-slate-400',
    cardRing: 'ring-slate-400/30',
  },
};

/**
 * Returns assigned staff IDs as normalized strings (supporting multi-staff and legacy single assignedTo).
 */
export function getLeadAssignedIds(lead: Lead): string[] {
  if (Array.isArray(lead.assignedStaffIds) && lead.assignedStaffIds.length > 0) {
    return lead.assignedStaffIds.map(id => String(id)).filter(Boolean);
  }
  if (lead.assignedTo !== undefined && lead.assignedTo !== null && String(lead.assignedTo).trim() !== '') {
    return [String(lead.assignedTo)];
  }
  return [];
}

/**
 * Checks whether a lead matches text search across name, destination, email, location,
 * lead reference (LD-0001), phone/WhatsApp digits, and assigned staff names.
 */
export function matchesLeadSearch(
  lead: Lead,
  rawQuery: string,
  staff: StaffMember[] = []
): boolean {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;

  if (
    (lead.name || '').toLowerCase().includes(q) ||
    (lead.destination || '').toLowerCase().includes(q) ||
    (lead.email || '').toLowerCase().includes(q) ||
    (lead.location || '').toLowerCase().includes(q) ||
    (lead.source || '').toLowerCase().includes(q)
  ) {
    return true;
  }

  if (lead.leadNumber) {
    const code = `ld-${String(lead.leadNumber).padStart(4, '0')}`;
    if (String(lead.leadNumber).includes(q) || code.includes(q)) return true;
  }

  // Phone / WhatsApp digit matching (supports typing partial digits or +91 numbers)
  const qDigits = q.replace(/\D/g, '');
  if (qDigits.length >= 3) {
    const phones = [lead.phone, lead.whatsapp, lead.altPhone].filter(Boolean) as string[];
    const last10Q = qDigits.length >= 10 ? normalisePhoneLast10(qDigits) : qDigits;
    for (const p of phones) {
      const pDigits = p.replace(/\D/g, '');
      if (pDigits.includes(qDigits) || (last10Q && pDigits.endsWith(last10Q))) {
        return true;
      }
    }
  }

  // Assigned staff member name matching
  const assignedIds = getLeadAssignedIds(lead);
  if (assignedIds.length > 0 && staff.length > 0) {
    for (const sid of assignedIds) {
      const member = staff.find(s => String(s.id) === sid);
      if (member?.name && member.name.toLowerCase().includes(q)) {
        return true;
      }
    }
  }

  return false;
}

export interface LeadFilterCriteria {
  search: string;
  activeTab: 'All' | LeadStage;
  ownerFilter: LeadOwnerFilter;
  sourceFilter: string;
  urgencyFilter: LeadUrgencyFilter;
  myStaffId: string;
  staff: StaffMember[];
  nextFollowUp: FollowUp | null;
  referenceNow?: Date;
}

/**
 * Applies Stage Tab + Owner + Source + Follow-up Urgency filters consistently across Table & Kanban.
 */
export function matchesLeadMultiFilters(
  lead: Lead,
  criteria: LeadFilterCriteria
): boolean {
  const {
    search,
    activeTab,
    ownerFilter,
    sourceFilter,
    urgencyFilter,
    myStaffId,
    staff,
    nextFollowUp,
    referenceNow = new Date(),
  } = criteria;

  if (activeTab !== 'All' && lead.status !== activeTab) return false;
  if (!matchesLeadSearch(lead, search, staff)) return false;

  const assignedIds = getLeadAssignedIds(lead);
  if (ownerFilter === 'unassigned') {
    if (assignedIds.length > 0) return false;
  } else if (ownerFilter === 'mine') {
    if (!myStaffId || !assignedIds.includes(String(myStaffId))) return false;
  } else if (ownerFilter !== 'all') {
    const targetId = ownerFilter.replace(/^staff:/, '');
    if (!assignedIds.includes(targetId)) return false;
  }

  if (sourceFilter && sourceFilter !== 'all') {
    const srcLow = (lead.source || '').trim().toLowerCase();
    if (sourceFilter === 'Partner Referral') {
      if (!lead.partnerId && srcLow !== 'partner referral') return false;
    } else if (srcLow !== sourceFilter.toLowerCase()) {
      return false;
    }
  }

  if (urgencyFilter !== 'all') {
    const isActive = lead.status !== 'Converted' && lead.status !== 'Cold';
    const startOfToday = new Date(referenceNow.getFullYear(), referenceNow.getMonth(), referenceNow.getDate()).getTime();
    const endOfToday = new Date(referenceNow.getFullYear(), referenceNow.getMonth(), referenceNow.getDate(), 23, 59, 59, 999).getTime();
    const fuMs = nextFollowUp?.scheduledAt ? new Date(nextFollowUp.scheduledAt).getTime() : null;

    if (urgencyFilter === 'overdue') {
      if (!fuMs || fuMs >= startOfToday) return false;
    } else if (urgencyFilter === 'today') {
      if (!fuMs || fuMs < startOfToday || fuMs > endOfToday) return false;
    } else if (urgencyFilter === 'high_value') {
      if (!isActive || (lead.potentialValue || 0) < 50000) return false;
    } else if (urgencyFilter === 'no_followup') {
      if (!isActive || Boolean(nextFollowUp)) return false;
    }
  }

  return true;
}

/**
 * Formats travel startDate cleanly (filtering out MySQL 1900-01-01 ghost dates) and flags departures within 14 days.
 */
export function getTravelUrgencyBadge(
  startDate?: string,
  referenceNow: Date = new Date()
): { label: string; formattedDate: string; isSoon: boolean; isPast: boolean } | null {
  if (!startDate) return null;
  const parsed = new Date(startDate);
  if (isNaN(parsed.getTime()) || parsed.getFullYear() <= 1900) return null;

  const formattedDate = parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });

  const todayMid = new Date(referenceNow.getFullYear(), referenceNow.getMonth(), referenceNow.getDate()).getTime();
  const depMid = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  const diffDays = Math.round((depMid - todayMid) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return { label: 'Departs Today', formattedDate, isSoon: true, isPast: false };
  if (diffDays > 0 && diffDays <= 14) return { label: `In ${diffDays}d`, formattedDate, isSoon: true, isPast: false };
  if (diffDays < 0) return { label: 'Past Date', formattedDate, isSoon: false, isPast: true };
  return { label: formattedDate, formattedDate, isSoon: false, isPast: false };
}

/**
 * Finds custom itineraries / packages saved in DataContext for this lead so status shows in list & drawer.
 */
export function findLinkedPackagesForLead(lead: Lead | null | undefined, packages: Package[] = []): Package[] {
  if (!lead || !Array.isArray(packages) || packages.length === 0) return [];
  const leadIdStr = String(lead.id);
  const custIdStr = lead.customerId ? String(lead.customerId) : '';

  return packages.filter(pkg => {
    if (lead.packageId && String(pkg.id) === String(lead.packageId)) return true;
    if (pkg.client_id && String(pkg.client_id) === leadIdStr) return true;
    if (custIdStr && pkg.client_id && String(pkg.client_id) === custIdStr) return true;
    const builderLeadId = pkg.builderData?.tripDetails?.leadId;
    if (builderLeadId && String(builderLeadId) === leadIdStr) return true;
    return false;
  });
}

/**
 * Computes Prev / Next lead ID inside the currently sorted/filtered list for sequential slide-over navigation.
 */
export function getAdjacentLeadId(
  orderedLeads: Lead[],
  currentId: string | null,
  direction: 'prev' | 'next'
): string | null {
  if (!currentId || !orderedLeads.length) return null;
  const idx = orderedLeads.findIndex(l => l.id === currentId);
  if (idx === -1) return null;
  const targetIdx = direction === 'prev' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= orderedLeads.length) return null;
  return orderedLeads[targetIdx].id;
}
