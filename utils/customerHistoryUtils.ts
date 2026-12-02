import {
    Booking,
    Coupon,
    Customer,
    CustomerMembership,
    Lead,
    MembershipPlan,
    Proposal,
    ProposalOption,
    ProposalTierType,
} from '../types';
import { phonesMatch } from './phoneUtils';
import { todayDateStr } from './tourReadiness';

export interface CustomerLoyaltySummary {
    activeMembership: CustomerMembership | null;
    plan: MembershipPlan | null;
    eligibleCoupons: Array<{
        coupon: Coupon;
        meetsMinAmount: boolean;
    }>;
    membershipDiscountLabel: string | null;
    whatsappOfferText: string | null;
}

export interface PastTripStyleSummary {
    customer: Customer | null;
    totalPastTrips: number;
    totalSpent: number;
    lastBookingTitle?: string;
    lastBookingDate?: string;
    lastBookingAmount?: number;
    preferredTier?: ProposalTierType;
    preferredStarRating?: ProposalOption['hotelStarRating'];
    preferredVehicle?: string;
    preferredMealPlan?: string;
    lastProposalOption?: ProposalOption;
    inclusionsToCopy: string[];
    preferenceTags: string[];
}

const VEHICLE_KEYWORDS = [
    'Innova Crysta', 'Innova', 'Tempo Traveller', 'Ertiga', 'Dzire', 'Sedan',
    'SUV', 'Hatchback', 'Volvo', 'Private Cab', 'Cab', 'Self Drive'
];

const MEAL_KEYWORDS = [
    'AP (All Meals)', 'MAP (Breakfast + Dinner)', 'CP (Breakfast)', 'EP (Room Only)',
    'All Meals', 'Breakfast & Dinner', 'Breakfast and Dinner', 'Breakfast', 'Half Board', 'Full Board', 'Veg', 'Jain'
];

export function buildFromCustomerLeadState(c: Customer) {
    return {
        id: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone,
        altPhone: c.altPhone || '',
        whatsapp: c.whatsapp || '',
        isWhatsappSame: c.isWhatsappSame !== undefined ? c.isWhatsappSame : true,
        location: c.location || '',
        address: c.address || '',
        officeAddress: c.officeAddress || '',
    };
}

export function matchCustomerForLead(
    lead: Pick<Lead, 'customerId' | 'email' | 'phone'> | null | undefined,
    customers: Customer[] = []
): Customer | null {
    if (!lead || !customers.length) return null;
    if (lead.customerId) {
        const byId = customers.find(c => String(c.id) === String(lead.customerId));
        if (byId) return byId;
    }
    const emailLower = lead.email?.trim().toLowerCase();
    return (
        customers.find(c => {
            if (emailLower && c.email?.trim().toLowerCase() === emailLower) return true;
            return (
                phonesMatch(lead.phone, c.phone) ||
                phonesMatch(lead.phone, c.altPhone) ||
                phonesMatch(lead.phone, c.whatsapp)
            );
        }) || null
    );
}

export function getCustomerLoyaltySummary(
    customerId: string | undefined,
    customerMemberships: CustomerMembership[] = [],
    coupons: Coupon[] = [],
    membershipPlans: MembershipPlan[] = [],
    leadPotentialValue = 0
): CustomerLoyaltySummary {
    const today = todayDateStr();

    const activeMembership = customerId
        ? customerMemberships.find(m => {
              if (String(m.customerId) !== String(customerId)) return false;
              if (m.status !== 'Active') return false;
              if (m.expiresOn && String(m.expiresOn).split('T')[0] < today) return false;
              return true;
          }) || null
        : null;

    const plan = activeMembership
        ? membershipPlans.find(p => String(p.id) === String(activeMembership.planId)) || null
        : null;

    let membershipDiscountLabel: string | null = null;
    if (activeMembership) {
        const mainBenefit =
            activeMembership.discountType === 'Flat_Amount' && activeMembership.discountFlat > 0
                ? `₹${activeMembership.discountFlat.toLocaleString('en-IN')} off`
                : activeMembership.discountPercent > 0
                  ? `${activeMembership.discountPercent}% off`
                  : null;
        const catParts: string[] = [];
        if (activeMembership.tourDiscount > 0) catParts.push(`Tour ${activeMembership.tourDiscount}%`);
        if (activeMembership.hotelDiscount > 0) catParts.push(`Hotel ${activeMembership.hotelDiscount}%`);
        if (activeMembership.cabDiscount > 0) catParts.push(`Cab ${activeMembership.cabDiscount}%`);
        if (activeMembership.flightDiscount > 0) catParts.push(`Flight ${activeMembership.flightDiscount}%`);
        membershipDiscountLabel = [mainBenefit, ...catParts].filter(Boolean).join(' · ') || 'Active Member Perks';
    }

    const eligibleCoupons = (coupons || [])
        .filter(c => {
            if (c.status !== 'Active') return false;
            const validFrom = c.validFrom ? String(c.validFrom).split('T')[0] : null;
            const validTo = c.validTo ? String(c.validTo).split('T')[0] : null;
            if (validFrom && validFrom > today) return false;
            if (validTo && validTo < today) return false;
            return true;
        })
        .map(coupon => ({
            coupon,
            meetsMinAmount:
                !coupon.minBookingAmount ||
                leadPotentialValue <= 0 ||
                leadPotentialValue >= coupon.minBookingAmount,
        }))
        .sort((a, b) => Number(b.meetsMinAmount) - Number(a.meetsMinAmount));

    const lines: string[] = [];
    if (activeMembership) {
        lines.push(`You hold our ${activeMembership.tier} Membership (${membershipDiscountLabel}).`);
    }
    if (eligibleCoupons.length > 0) {
        const top = eligibleCoupons[0].coupon;
        const valText =
            top.discountType === 'Percentage'
                ? `${top.discountValue}% off`
                : `₹${Number(top.discountValue).toLocaleString('en-IN')} off`;
        lines.push(`Use repeat-guest code *${top.code}* for ${valText}!`);
    }

    return {
        activeMembership,
        plan,
        eligibleCoupons,
        membershipDiscountLabel,
        whatsappOfferText: lines.length > 0 ? lines.join(' ') : null,
    };
}

function detectKeyword(texts: string[], keywords: string[]): string | undefined {
    const joined = texts.filter(Boolean).join(' | ');
    if (!joined) return undefined;
    for (const kw of keywords) {
        if (joined.toLowerCase().includes(kw.toLowerCase())) {
            return kw;
        }
    }
    return undefined;
}

export function getCustomerPastTripStyle(
    lead: Lead | null | undefined,
    customers: Customer[] = [],
    bookings: Booking[] = [],
    leads: Lead[] = [],
    proposals: Proposal[] = [],
    excludeProposalId?: string
): PastTripStyleSummary | null {
    if (!lead) return null;

    const customer = matchCustomerForLead(lead, customers);
    const isReturning = Boolean(lead.isReturningCustomer || customer || (lead.matchedCustomerBookingsCount || 0) > 0);

    // Match customer's past non-cancelled bookings
    const pastBookings = (bookings || [])
        .filter(b => {
            if (String(b.status) === 'Cancelled') return false;
            if (customer?.id && b.customerId && String(b.customerId) === String(customer.id)) return true;
            if (lead.customerId && b.customerId && String(b.customerId) === String(lead.customerId)) return true;
            const cEmail = (customer?.email || lead.email)?.trim().toLowerCase();
            if (cEmail && b.email?.trim().toLowerCase() === cEmail) return true;
            return (
                phonesMatch(customer?.phone || lead.phone, b.phone) ||
                phonesMatch(customer?.whatsapp, b.phone)
            );
        })
        .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

    // Find all leads belonging to the same customer to locate past proposals
    const customerLeadIds = new Set<string>([lead.id]);
    for (const l of leads || []) {
        if (customer?.id && l.customerId && String(l.customerId) === String(customer.id)) {
            customerLeadIds.add(l.id);
        } else if (phonesMatch(customer?.phone || lead.phone, l.phone)) {
            customerLeadIds.add(l.id);
        }
    }

    const pastProposals = (proposals || [])
        .filter(p => {
            if (excludeProposalId && String(p.id) === String(excludeProposalId)) return false;
            return p.leadId && customerLeadIds.has(String(p.leadId));
        })
        .sort((a, b) => {
            const score = (s: string) => (s === 'Accepted' ? 2 : s === 'Sent' ? 1 : 0);
            const diff = score(b.status) - score(a.status);
            if (diff !== 0) return diff;
            return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        });

    const preferredProposal = pastProposals[0];
    const lastProposalOption =
        preferredProposal?.options?.find(o => o.tier === 'Deluxe' || o.tier === 'Luxury') ||
        preferredProposal?.options?.[0];

    const lastBooking = pastBookings[0];

    if (!isReturning && pastBookings.length === 0 && !preferredProposal) {
        return null;
    }

    const textPool: string[] = [
        lead.preferences || '',
        lead.notes || '',
        lastBooking?.details || '',
        lastBooking?.title || '',
        ...(lastBooking?.supplierBookings?.map(sb => `${sb.serviceType || ''} ${sb.notes || ''}`) || []),
        ...(lastProposalOption?.inclusions || []),
        lastProposalOption?.description || '',
    ];

    const preferredVehicle = detectKeyword(textPool, VEHICLE_KEYWORDS);
    const preferredMealPlan = detectKeyword(textPool, MEAL_KEYWORDS);

    let preferredStarRating = lastProposalOption?.hotelStarRating;
    if (!preferredStarRating) {
        const joined = textPool.join(' ').toLowerCase();
        if (joined.includes('5 star') || joined.includes('5★') || joined.includes('luxury')) {
            preferredStarRating = '5 Star';
        } else if (joined.includes('4 star') || joined.includes('4★') || joined.includes('deluxe')) {
            preferredStarRating = '4 Star';
        } else if (joined.includes('heritage') || joined.includes('boutique')) {
            preferredStarRating = 'Boutique / Heritage';
        } else if (joined.includes('3 star') || joined.includes('3★')) {
            preferredStarRating = '3 Star';
        }
    }

    let preferredTier = lastProposalOption?.tier;
    if (!preferredTier && preferredStarRating) {
        preferredTier =
            preferredStarRating === '5 Star'
                ? 'Luxury'
                : preferredStarRating === '4 Star'
                  ? 'Deluxe'
                  : 'Standard';
    }

    const preferenceTags: string[] = [
        ...(customer?.preferences?.dietary || []),
        ...(customer?.preferences?.accommodation || []),
        ...(customer?.preferences?.flight || []),
        ...(customer?.tags || []),
    ].filter(Boolean);

    const totalSpent = pastBookings.reduce((sum, b) => sum + (Number(b.amount) || 0), 0) || customer?.totalSpent || 0;

    return {
        customer,
        totalPastTrips: Math.max(pastBookings.length, customer?.bookingsCount || 0, lead.matchedCustomerBookingsCount || 0),
        totalSpent,
        lastBookingTitle: lastBooking?.title,
        lastBookingDate: lastBooking?.date,
        lastBookingAmount: lastBooking?.amount,
        preferredTier,
        preferredStarRating,
        preferredVehicle,
        preferredMealPlan,
        lastProposalOption,
        inclusionsToCopy: lastProposalOption?.inclusions?.slice(0, 6) || [],
        preferenceTags: Array.from(new Set(preferenceTags)).slice(0, 6),
    };
}
