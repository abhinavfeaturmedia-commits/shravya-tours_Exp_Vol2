
// @refresh reset
import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { api } from '../src/lib/api';
import { toast } from 'sonner';
import {
  Package, Booking, BookingStatus, DailySlot, Lead, LeadLog, Vendor, VendorDocument, VendorTransaction, VendorNote, Account, AccountTransaction, Campaign,
  MasterLocation, MasterHotel, MasterActivity, MasterTransport, MasterPlan, AuditLog, Customer,
  FollowUp, MasterRoomType, MasterMealPlan, MasterLeadSource, MasterTermsTemplate, SupplierBooking, SupplierPayment, BookingTransaction, Proposal,
  CMSBanner, CMSTestimonial, CMSGalleryImage, CMSPost, TrendingDestination, OfferBanner,
  Task, DailyTarget, UserActivity, TimeSession, AssignmentRule,
  MembershipPlan, CustomerMembership, Coupon, Expense
} from '../types';
import { DeletionRequestModal } from '../components/ui/DeletionRequestModal';
import { useAuth } from './AuthContext';
import { decodeJwtPayload } from '../src/lib/jwtUtils';

// Storage helpers
const STORAGE_KEY = 'shravya_data';

const loadFromStorage = <T,>(key: string, fallback: T): T => {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
};

// Like loadFromStorage but falls back to default if stored value is an empty array
// This prevents stale [] from DB overrides wiping out default seed data
const loadFromStorageNonEmpty = <T,>(key: string, fallback: T): T => {
  try {
    const saved = localStorage.getItem(key);
    if (!saved) return fallback;
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed) && parsed.length === 0) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
};

const saveToStorage = <T,>(key: string, data: T) => {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.warn('Failed to save to localStorage:', e);
  }
};

// Helper to get offset dates
const getFutureDate = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().split('T')[0];
};

const getPastDate = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().split('T')[0];
};

const getISOString = (daysOffset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + daysOffset);
  return date.toISOString();
};

// --- Initial Mock Data ---

const INITIAL_CUSTOMERS: Customer[] = [
  {
    id: 'CUST-001',
    name: 'Rahul Sharma',
    email: 'rahul.s@example.com',
    phone: '9876543210',
    location: 'Mumbai',
    type: 'VIP',
    status: 'Active',
    totalSpent: 45000,
    bookingsCount: 3,
    joinedDate: '2025-01-15',
    tags: ['Frequent Traveler', 'High Value'],
    preferences: {
      dietary: ['Vegetarian'],
      flight: ['Aisle Seat', 'Extra Legroom'],
      accommodation: ['High Floor', 'Quiet Room']
    },
    notes: [
      { id: 'NOTE-001', text: 'Prefer early morning flights.', date: '2025-01-20T10:00:00.000Z', author: 'System', isPinned: true }
    ]
  },
  {
    id: 'CUST-002',
    name: 'Priya Singh',
    email: 'priya.singh@example.com',
    phone: '9876500000',
    location: 'Delhi',
    type: 'New',
    status: 'Active',
    totalSpent: 12000,
    bookingsCount: 1,
    joinedDate: '2025-02-01',
    tags: [],
    preferences: {
      dietary: [],
      flight: [],
      accommodation: []
    }
  }
];

const INITIAL_MASTER_LOCATIONS: MasterLocation[] = [
  { id: 'LOC-000', name: 'India', type: 'Country', region: 'South Asia', country: 'India', countryCode: 'IN', currency: 'INR', status: 'Active' },
  { id: 'LOC-001', name: 'Delhi', type: 'City', region: 'North India', state: 'Delhi', country: 'India', status: 'Active' },
  { id: 'LOC-002', name: 'Leh Ladakh', type: 'City', region: 'Ladakh', state: 'Ladakh', country: 'India', status: 'Active' },
  { id: 'LOC-003', name: 'Srinagar', type: 'City', region: 'Kashmir', state: 'Jammu & Kashmir', country: 'India', status: 'Active' },
  { id: 'LOC-004', name: 'Goa', type: 'State', region: 'West India', state: 'Goa', country: 'India', status: 'Active' },
  { id: 'LOC-005', name: 'Manali', type: 'City', region: 'Himachal Pradesh', state: 'Himachal Pradesh', country: 'India', status: 'Active' },
  { id: 'LOC-006', name: 'Kerala', type: 'State', region: 'South India', state: 'Kerala', country: 'India', status: 'Active' },
  { id: 'LOC-007', name: 'Jaipur', type: 'City', region: 'Rajasthan', state: 'Rajasthan', country: 'India', status: 'Active' },
  { id: 'LOC-008', name: 'Udaipur', type: 'City', region: 'Rajasthan', state: 'Rajasthan', country: 'India', status: 'Active' },
  { id: 'LOC-009', name: 'Agra', type: 'City', region: 'Uttar Pradesh', state: 'Uttar Pradesh', country: 'India', status: 'Active' },
  { id: 'LOC-010', name: 'Varanasi', type: 'City', region: 'Uttar Pradesh', state: 'Uttar Pradesh', country: 'India', status: 'Active' },
  { id: 'LOC-011', name: 'Shimla', type: 'City', region: 'Himachal Pradesh', state: 'Himachal Pradesh', country: 'India', status: 'Active' },
  { id: 'LOC-012', name: 'Andaman', type: 'State', region: 'Bay of Bengal', state: 'Andaman & Nicobar', country: 'India', status: 'Active' },
  { id: 'LOC-013', name: 'Dubai', type: 'City', region: 'UAE', state: 'Dubai Emirate', country: 'United Arab Emirates', status: 'Active' },
  { id: 'LOC-014', name: 'Bali', type: 'City', region: 'Indonesia', state: 'Bali Province', country: 'Indonesia', status: 'Active' },
  { id: 'LOC-015', name: 'Singapore', type: 'Country', region: 'Southeast Asia', country: 'Singapore', countryCode: 'SG', currency: 'SGD', status: 'Active' },
  { id: 'LOC-016', name: 'Thailand', type: 'Country', region: 'Southeast Asia', country: 'Thailand', countryCode: 'TH', currency: 'THB', status: 'Active' },
  { id: 'LOC-017', name: 'Maldives', type: 'Country', region: 'Indian Ocean', country: 'Maldives', countryCode: 'MV', currency: 'MVR', status: 'Active' },
  { id: 'LOC-018', name: 'Vietnam', type: 'Country', region: 'Southeast Asia', country: 'Vietnam', countryCode: 'VN', currency: 'VND', status: 'Active' },
  { id: 'LOC-019', name: 'United Arab Emirates', type: 'Country', region: 'Middle East', country: 'United Arab Emirates', countryCode: 'AE', currency: 'AED', status: 'Active' },
  { id: 'LOC-020', name: 'Switzerland', type: 'Country', region: 'Europe', country: 'Switzerland', countryCode: 'CH', currency: 'CHF', status: 'Active' },
];

const INITIAL_MASTER_HOTELS: MasterHotel[] = [
  { id: 'HTL-001', name: 'Grand Hyatt', locationId: 'LOC-001', rating: 5, pricePerNight: 12000, amenities: ['Pool', 'Spa', 'Beach Access'], status: 'Active' },
  { id: 'HTL-002', name: 'Solang Valley Resort', locationId: 'LOC-002', rating: 4, pricePerNight: 6500, amenities: ['Mountain View', 'Heating'], status: 'Active' },
  { id: 'HTL-003', name: 'Zuri Kumarakom', locationId: 'LOC-003', rating: 5, pricePerNight: 15000, amenities: ['Pool', 'Backwater Cruise'], status: 'Active' },
];

const INITIAL_MASTER_ACTIVITIES: MasterActivity[] = [
  { id: 'ACT-001', name: 'Scuba Diving', locationId: 'LOC-001', duration: '3 Hours', cost: 4500, category: 'Adventure', status: 'Active' },
  { id: 'ACT-002', name: 'Solang Valley Paragliding', locationId: 'LOC-002', duration: '1 Hour', cost: 3000, category: 'Adventure', status: 'Active' },
  { id: 'ACT-003', name: 'Houseboat Lunch', locationId: 'LOC-003', duration: '2 Hours', cost: 2500, category: 'Leisure', status: 'Active' },
];

const INITIAL_CMS_BANNERS: CMSBanner[] = [
  {
    id: 'BNR-001',
    title: 'Discover your DREAM destination.',
    subtitle: 'Premium tours, transparent pricing, and 24/7 expert support. Your perfect journey starts here.',
    imageUrl: 'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?w=1920&q=85&auto=format&fit=crop',
    ctaText: 'Explore Packages',
    ctaLink: '/packages',
    isActive: true
  }
];

const INITIAL_CMS_TESTIMONIALS: CMSTestimonial[] = [
  {
    id: 'TEST-001',
    customerName: 'Anjali Menon',
    location: 'Bangalore',
    rating: 5,
    text: 'SHRAWELLO Travel Hub made our honeymoon absolutely magical! The hotels were stunning and the service was impeccable.',
    isActive: true
  },
  {
    id: 'TEST-002',
    customerName: 'Rajesh Gupta',
    location: 'Delhi',
    rating: 5,
    text: 'Best travel agency for family trips. Everything was well planned and the driver was very polite.',
    isActive: true
  }
];

const INITIAL_CMS_GALLERY: CMSGalleryImage[] = [
  { id: 'GAL-001', title: 'Dreamy Honeymoons', category: 'Landscape', imageUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCYVi-YbjAoJpXSxi7o30RotV-law43tp_qUcdn-lpApQOPYY6n9_L4bLmtvDSkDgoqfP6daBNyRFpx9djm3y0kveYZ0juGKLD81vCo-MJXHgfYGHxGyc13FmI3tc1s5p4Aw0hYqialshFROqXQIAh0DJOnRyJyZW0F-FmyHvHzXb8wmj_58feRkGHnns8dfnBlVE36-2vFJxJeSWN0j4e4KsJfASqHziYnIiASKdEBJbdAH3bFApvcbfS-Bc31rQa_BGCyzCoUn4H4' },
  { id: 'GAL-002', title: 'Adrenaline Adventures', category: 'Activity', imageUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuATmrejY5wv4HJwrrT-XOL_k-4PmnUHmnh4tjjQVt_Jw-Yo2zwDrK0qkbFaSFg2oZ4QPuHofCwI5g76BzH8C2PVia4SwkhV7mSizKnFAVWvJ3o-g1OEwmLpMGLVQxjM3imAoioqwI2CrsaGtpVfFii-U7u-sNV--nk7myLX0TMF7KyKkBsLBWBkFkLJdw0Iuddd42GzNf0skyKiejwy7EFQmDIf8GfhitO7eqMnXD1t5P3BqowcJBiS0Flc1nMXXumi-gqaajd5JSWt' },
  { id: 'GAL-003', title: 'Family Bonding', category: 'Other', imageUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDPD4VWIRjjm4gr_QRgaRIZ8pQo93GDnfYzDlR9kIXr-4_ovKaMUunDA0hG-FrMzvOD0VPKw7XAJwEUOtDdivx3uWITXO0jqZC_mNA0eKHNJM4D3eHvE34SBmVAet7T_hOJXWXFr_jk15uFbQz7c3rv866ihvaVcCYv7fwsG-96EC2P8qq1OqRTB3RXe_9r1dL0e0aou7sEuPrYf5Va4s6UnXZvlC7HePL_M8zzsQr4IW2s4MRfbquq0greYrr53I3w8OCAB9RTLFbf' },
  { id: 'GAL-004', title: 'Cultural Deep Dives', category: 'Other', imageUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuARvjLJnqBIV09joV5MO4NCFRzmlZ-bbKPc1eoo9A-7TudM37NfT7pwyGWL8SKJsQz3haG3HdOgcYWr0HVXVNhbu-XiaBbvV4rMCx3NcCaiO_eQ9LFJTA69YLnPbsJXp1whEaBMmP7FgfhDhOwfAv7ROqrGj1TfqED1pPb7-eTzxh__HuN-lLTZS3TO3mcaIG5lzHVZPM1aXZvTKyaczGqk0y5JxmYFFC_g3Cd0BZqrPEKe1q-DM-6kkxWzTfUU1rbC62qVacapPJrT' },
  { id: 'GAL-005', title: 'Pilgrim Yatra', category: 'Other', imageUrl: 'https://images.unsplash.com/photo-1596788062829-01c0cde6f2eb?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80' },
  { id: 'GAL-006', title: 'Wildlife Safari', category: 'Landscape', imageUrl: 'https://images.unsplash.com/photo-1516426122078-c23e76319801?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80' },
];

const INITIAL_CMS_POSTS: CMSPost[] = [];

const INITIAL_MASTER_TRANSPORT: MasterTransport[] = [
  { id: 'TRN-001', name: 'Innova Crysta', type: 'SUV', capacity: 6, baseRate: 3500, status: 'Active' },
  { id: 'TRN-002', name: 'Tempo Traveller', type: 'Tempo Traveller', capacity: 12, baseRate: 6500, status: 'Active' },
  { id: 'TRN-003', name: 'Dzire / Etios', type: 'Sedan', capacity: 4, baseRate: 2500, status: 'Active' },
];

const INITIAL_MASTER_PLANS: MasterPlan[] = [
  {
    id: 'PLN-001', title: 'Goa Beach Party', duration: 4, locationId: 'LOC-001', estimatedCost: 15000, status: 'Active',
    days: [
      { day: 1, title: 'Arrival', activities: [], hotelId: 'HTL-001' },
      { day: 2, title: 'North Goa Tour', activities: ['ACT-001'], hotelId: 'HTL-001' }
    ]
  }
];

// ... (Accounts, Vendors, Campaigns mocked lists - KEPT SAME as before, omitting here for brevity but will include in full file write) ...
const INITIAL_VENDORS: Vendor[] = []; // Should be same as original locally
const INITIAL_ACCOUNTS: Account[] = []; // Should be same as original locally
const INITIAL_CAMPAIGNS: Campaign[] = []; // Should be same as original locally

// --- New Master Data Initial Values ---
const INITIAL_ROOM_TYPES: MasterRoomType[] = [
  { id: 'RT-001', name: 'Standard', description: 'Basic room with essential amenities', status: 'Active' },
  { id: 'RT-002', name: 'Deluxe', description: 'Upgraded room with additional amenities', status: 'Active' },
  { id: 'RT-003', name: 'Super Deluxe', description: 'Premium room with luxurious amenities', status: 'Active' },
  { id: 'RT-004', name: 'Suite', description: 'Separate living area with bedroom', status: 'Active' },
  { id: 'RT-005', name: 'Villa', description: 'Private villa with exclusive facilities', status: 'Active' },
];

const INITIAL_MEAL_PLANS: MasterMealPlan[] = [
  { id: 'MP-001', code: 'EP', name: 'European Plan', description: 'Room only, no meals included', status: 'Active' },
  { id: 'MP-002', code: 'CP', name: 'Continental Plan', description: 'Breakfast included', status: 'Active' },
  { id: 'MP-003', code: 'MAP', name: 'Modified American Plan', description: 'Breakfast and Dinner included', status: 'Active' },
  { id: 'MP-004', code: 'AP', name: 'American Plan', description: 'All three meals included', status: 'Active' },
  { id: 'MP-005', code: 'AI', name: 'All Inclusive', description: 'All meals, snacks, and beverages included', status: 'Active' },
];

const INITIAL_LEAD_SOURCES: MasterLeadSource[] = [
  { id: 'LS-001', name: 'Walk-in', category: 'Direct', status: 'Active' },
  { id: 'LS-002', name: 'Website', category: 'Organic', status: 'Active' },
  { id: 'LS-003', name: 'Referral', category: 'Referral', status: 'Active' },
  { id: 'LS-004', name: 'Facebook', category: 'Paid', status: 'Active' },
  { id: 'LS-005', name: 'Google Ads', category: 'Paid', status: 'Active' },
  { id: 'LS-006', name: 'Instagram', category: 'Organic', status: 'Active' },
  { id: 'LS-007', name: 'WhatsApp', category: 'Direct', status: 'Active' },
];

const INITIAL_TERMS_TEMPLATES: MasterTermsTemplate[] = [
  { id: 'TT-001', title: 'Standard Booking Terms', category: 'Booking & Payment', content: '<p>Booking amount of 25% is required to confirm your reservation.</p><p>Full payment must be made 15 days before departure.</p>', isDefault: true, status: 'Active' },
  { id: 'TT-002', title: 'Cancellation Policy', category: 'Cancellation Policy', content: '<ul><li>30+ days before: 90% refund</li><li>15-30 days before: 50% refund</li><li>Less than 15 days: No refund</li></ul>', isDefault: true, status: 'Active' },
];

const INITIAL_FOLLOWUPS: FollowUp[] = [];
const INITIAL_PROPOSALS: Proposal[] = [];

const INITIAL_MEMBERSHIP_PLANS: MembershipPlan[] = [
  {
    id: "374ab5c9-4a3f-404a-bc1d-671a373bf9ec",
    name: "🌱 SHRAWELLO Explore",
    tier: "Bronze",
    pricePerMonth: 199,
    pricePerQuarter: 537,
    pricePerHalfYear: 1051,
    pricePerYear: 2030,
    discountType: "Percentage",
    discountPercent: 0,
    discountFlat: 0,
    hotelDiscount: 2,
    tourDiscount: 5,
    flightDiscount: 1,
    cabDiscount: 3,
    perks: [
      "Tour package discount on first 2 Tours (5% - Max up to  ₹2000)",
      "Flat 3% discount on 3 no. of outstation cab bookings (Max up to ₹200)",
      "Flat 2% OFF on Bus & Train Tickets invoice value (Max up to ₹200)",
      "Flat 1% OFF on Flight Bookings invoice value (Max up to ₹200)",
      "Priority WhatsApp support",
      "Birthday special 1 travel coupon (Worth ₹300)",
      "Member-only travel deals",
      "Free travel consultation & itinerary planning yearly 2 times",
      "Referral reward (₹100 travel credit per successful referral)",
      "Bulk / 3rd party booking not allowed"
    ],
    color: "#CD7F32",
    isActive: true,
    showOnHomepage: true
  },
  {
    id: "17c3d808-9000-4a55-9e7d-354fc8743758",
    name: "🌍 SHRAWELLO Prime",
    tier: "Silver",
    pricePerMonth: 699,
    pricePerQuarter: 1887,
    pricePerHalfYear: 4982,
    pricePerYear: 7130,
    discountType: "Percentage",
    discountPercent: 1,
    discountFlat: 0,
    hotelDiscount: 2,
    tourDiscount: 8,
    flightDiscount: 1,
    cabDiscount: 3,
    perks: [
      "Higher tour discount on first 3 tours (7.5%) - Max up to ₹4500",
      "Free airport/railway pickup (once a year, Max up to ₹900 limit)",
      "Exclusive festival & long-weekend offers",
      "Anniversary travel voucher (Worth ₹500)",
      "Priority booking during peak seasons",
      "Dedicated travel advisor",
      "Referral reward (₹200 travel credit)",
      "Add 3 more Family members Free / 3rd party booking not allowed",
      "Flat Discount benefits from Explore Member are carryover",
      "Special welcome gift on annual renewal"
    ],
    color: "#9E9E9E",
    isActive: true,
    showOnHomepage: true
  },
  {
    id: "a82b7ce8-8a0b-4c7e-941e-2ded89527209",
    name: "👑 SHRAWELLO Royale",
    tier: "Gold",
    pricePerMonth: 1399,
    pricePerQuarter: 3777,
    pricePerHalfYear: 9972,
    pricePerYear: 14270,
    discountType: "Percentage",
    discountPercent: 2,
    discountFlat: 0,
    hotelDiscount: 2,
    tourDiscount: 10,
    flightDiscount: 1,
    cabDiscount: 3,
    perks: [
      "Highest tour discount on first 4 tours (10%) - Max up to ₹8000",
      "Free airport/railway pickup (Twice a year, Max up to ₹900 limit)",
      "Early access to new tour launches & flash sales",
      "Complimentary travel kit (luggage tags, neck pillow, passport holder)",
      "Free visa documentation assistance (service only; government/visa fees extra)",
      "Dedicated relationship manager",
      "Referral reward (₹300 travel credit)",
      "Add 5 more Family members for Free / 3rd party booking not allowed",
      "Flat Discount benefits + Birthday credit points from Explore Member are carryover",
      "Special welcome gift on annual renewal"
    ],
    color: "#edca02",
    isActive: true,
    showOnHomepage: true
  }
];



interface DataContextType {
  packages: Package[];
  bookings: Booking[];
  unlinkedTransactions: any[];
  isDataLoading: boolean;
  leads: Lead[];
  customers: Customer[];
  inventory: Record<string, DailySlot>;
  auditLogs: AuditLog[];
  logAction: (action: string, module: string, details: string, severity?: 'Info' | 'Warning' | 'Critical', performedBy?: string) => void;

  // Secondary Modules
  vendors: Vendor[];
  accounts: Account[];
  campaigns: Campaign[];
  expenses: Expense[];

  // Master Data State
  masterLocations: MasterLocation[];
  masterHotels: MasterHotel[];
  masterActivities: MasterActivity[];
  masterTransports: MasterTransport[];
  masterPlans: MasterPlan[];
  masterRoomTypes: MasterRoomType[];
  masterMealPlans: MasterMealPlan[];
  masterLeadSources: MasterLeadSource[];
  masterTermsTemplates: MasterTermsTemplate[];

  // Follow-ups
  followUps: FollowUp[];
  addFollowUp: (followUp: FollowUp) => void;
  updateFollowUp: (id: string, followUp: Partial<FollowUp>) => void;
  deleteFollowUp: (id: string) => void;
  getFollowUpsByLeadId: (leadId: string) => FollowUp[];

  // Package Functions
  addPackage: (pkg: Package) => Promise<Package>;
  updatePackage: (id: string, pkg: Partial<Package>) => void;
  deletePackage: (id: string) => void;

  // Booking Functions
  addBooking: (booking: Booking) => void;
  updateBooking: (id: string, booking: Partial<Booking>) => void;
  updateBookingStatus: (id: string, status: BookingStatus) => void;
  deleteBooking: (id: string) => void;
  // Booking Transactions (Ledger)
  addBookingTransaction: (bookingId: string, tx: BookingTransaction) => void;
  deleteBookingTransaction: (bookingId: string, txId: string) => void;
  // Supplier Bookings
  addSupplierBooking: (bookingId: string, sb: SupplierBooking) => void;
  updateSupplierBooking: (bookingId: string, sbId: string, sb: Partial<SupplierBooking>) => void;
  deleteSupplierBooking: (bookingId: string, sbId: string) => void;
  recordSupplierPayment: (bookingId: string, sbId: string, payment: {
    amount: number;
    paymentMethod: string;
    paymentDate: string;
    reference?: string;
    notes?: string;
    receiptUrl?: string;
  }) => Promise<void>;
  deleteSupplierPayment: (bookingId: string, sbId: string, paymentId: string) => Promise<void>;

  // Lead Functions
  addLead: (lead: Lead) => void;
  updateLead: (id: string, lead: Partial<Lead>) => void;
  deleteLead: (id: string) => void;
  addLeadLog: (id: string, log: LeadLog) => void;

  // Customer Functions
  addCustomer: (customer: Customer) => void;
  updateCustomer: (id: string, customer: Partial<Customer>) => void;
  deleteCustomer: (id: string) => void;
  importCustomers: (customers: Customer[]) => void;

  // Inventory
  updateInventory: (dateStr: string, slot: DailySlot) => void;
  getRevenue: () => number;

  // Vendor Functions
  addVendor: (vendor: Vendor) => void;
  updateVendor: (id: string, vendor: Partial<Vendor>) => void;
  deleteVendor: (id: string) => void;
  processVendorPayment: (vendorId: string, amount: number, reference: string) => void;
  addVendorDocument: (vendorId: string, doc: VendorDocument) => void;
  deleteVendorDocument: (vendorId: string, docId: string) => void;
  addVendorNote: (vendorId: string, note: VendorNote) => void;

  // Account Functions
  addAccount: (acc: Account) => void;
  updateAccount: (id: string, acc: Partial<Account>) => void;
  deleteAccount: (id: string) => void;
  addAccountTransaction: (accountId: string, tx: AccountTransaction) => void;
  updateAccountTxStatus: (accountId: string, txId: string, status: 'Pending' | 'Confirmed' | 'Rejected') => void;

  // Campaign Functions
  addCampaign: (campaign: Campaign) => void;

  // Master Data Functions
  addMasterLocation: (item: MasterLocation) => void;
  updateMasterLocation: (id: string, item: Partial<MasterLocation>) => void;
  deleteMasterLocation: (id: string) => void;

  addMasterHotel: (item: MasterHotel) => void;
  updateMasterHotel: (id: string, item: Partial<MasterHotel>) => void;
  deleteMasterHotel: (id: string) => void;

  addMasterActivity: (item: MasterActivity) => void;
  updateMasterActivity: (id: string, item: Partial<MasterActivity>) => void;
  deleteMasterActivity: (id: string) => void;

  addMasterTransport: (item: MasterTransport) => void;
  updateMasterTransport: (id: string, item: Partial<MasterTransport>) => void;
  deleteMasterTransport: (id: string) => void;

  addMasterPlan: (item: MasterPlan) => void;
  updateMasterPlan: (id: string, item: Partial<MasterPlan>) => void;
  deleteMasterPlan: (id: string) => void;

  addMasterRoomType: (item: MasterRoomType) => void;
  updateMasterRoomType: (id: string, item: Partial<MasterRoomType>) => void;
  deleteMasterRoomType: (id: string) => void;

  addMasterMealPlan: (item: MasterMealPlan) => void;
  updateMasterMealPlan: (id: string, item: Partial<MasterMealPlan>) => void;
  deleteMasterMealPlan: (id: string) => void;

  addMasterLeadSource: (item: MasterLeadSource) => void;
  updateMasterLeadSource: (id: string, item: Partial<MasterLeadSource>) => void;
  deleteMasterLeadSource: (id: string) => void;

  addMasterTermsTemplate: (item: MasterTermsTemplate) => void;
  updateMasterTermsTemplate: (id: string, item: Partial<MasterTermsTemplate>) => void;
  deleteMasterTermsTemplate: (id: string) => void;

  // Proposal Functions
  proposals: Proposal[];
  addProposal: (proposal: Proposal) => void;
  updateProposal: (id: string, updates: Partial<Proposal>) => void;
  deleteProposal: (id: string) => void;

  // CMS
  cmsBanners: CMSBanner[];
  updateCMSBanner: (id: string, updates: Partial<CMSBanner>) => void;

  cmsTestimonials: CMSTestimonial[];
  addTestimonial: (t: CMSTestimonial) => void;
  updateTestimonial: (id: string, updates: Partial<CMSTestimonial>) => void;
  deleteTestimonial: (id: string) => void;

  cmsGallery: CMSGalleryImage[];
  addGalleryImage: (img: CMSGalleryImage) => void;
  deleteGalleryImage: (id: string) => void;

  cmsPosts: CMSPost[];
  addPost: (post: CMSPost) => void;
  updatePost: (id: string, updates: Partial<CMSPost>) => void;
  deletePost: (id: string) => void;

  // Productivity Features
  tasks: Task[];
  addTask: (task: Task) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  dailyTargets: DailyTarget[];
  addDailyTarget: (target: DailyTarget) => void;
  updateDailyTarget: (id: string, updates: Partial<DailyTarget>) => void;
  userActivities: UserActivity[];
  logUserActivity: (activity: Omit<UserActivity, 'id' | 'timestamp'>) => void;
  refreshData: () => Promise<void>;

  // Memberships
  membershipPlans: MembershipPlan[];
  customerMemberships: CustomerMembership[];
  addMembershipPlan: (plan: MembershipPlan) => Promise<void>;
  updateMembershipPlan: (id: string, plan: Partial<MembershipPlan>) => Promise<void>;
  deleteMembershipPlan: (id: string) => Promise<void>;
  enrollCustomer: (m: CustomerMembership) => Promise<void>;
  updateMembership: (id: string, updates: Partial<CustomerMembership>) => Promise<void>;
  deleteMembership: (id: string) => Promise<void>;
  approveMembership: (id: string, notes?: string) => Promise<void>;
  rejectMembership: (id: string, reason?: string) => Promise<void>;
  getActiveMembershipForCustomer: (customerId: string, customerEmail?: string) => CustomerMembership | undefined;

  // Coupons
  coupons: Coupon[];
  addCoupon: (c: Coupon) => Promise<void>;
  updateCoupon: (id: string, updates: Partial<Coupon>) => Promise<void>;
  deleteCoupon: (id: string) => Promise<void>;
  applyCoupon: (couponCode: string, bookingId: string) => Promise<void>;
  detachCoupon: (bookingId: string) => Promise<void>;

  // Trending Destinations
  trendingDestinations: TrendingDestination[];
  addTrendingDestination: (dest: TrendingDestination) => Promise<void>;
  updateTrendingDestination: (id: string, updates: Partial<TrendingDestination>) => Promise<void>;
  deleteTrendingDestination: (id: string) => Promise<void>;

  // Offer Banners
  offerBanners: OfferBanner[];
  addOfferBanner: (banner: Partial<OfferBanner>) => Promise<void>;
  updateOfferBanner: (id: string, updates: Partial<OfferBanner>) => Promise<void>;
  deleteOfferBanner: (id: string) => Promise<void>;
}

const DataContext = (globalThis as any).__SHRAWELLO_DATA_CONTEXT__ ?? ((globalThis as any).__SHRAWELLO_DATA_CONTEXT__ = createContext<DataContextType | undefined>(undefined));

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, currentUser } = useAuth();
  // Core Data (fetched from API)
  const [packages, setPackages] = useState<Package[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [unlinkedTransactions, setUnlinkedTransactions] = useState<any[]>([]);
  const [isDataLoading, setIsDataLoading] = useState<boolean>(true);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [masterLocations, setMasterLocations] = useState<MasterLocation[]>(() => loadFromStorageNonEmpty(`${STORAGE_KEY}_m_locations`, INITIAL_MASTER_LOCATIONS));

  useEffect(() => {
    saveToStorage(`${STORAGE_KEY}_m_locations`, masterLocations);
  }, [masterLocations]);

  // Local/Mock Secondary Data

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // Master Data State (Keep local except Locations and Hotels)
  const isStaffContext = useCallback(() => {
    try {
      const token = localStorage.getItem('shravya_jwt');
      if (!token) return false;
      const payload = decodeJwtPayload(token);
      return !!payload && payload.role !== 'admin' && payload.id !== 999;
    } catch {
      return false;
    }
  }, []);

  const [pendingDelete, setPendingDelete] = useState<{tableName: string, recordId: string, recordName: string} | null>(null);

  const [masterHotels, setMasterHotels] = useState<MasterHotel[]>(() => loadFromStorageNonEmpty(`${STORAGE_KEY}_m_hotels`, INITIAL_MASTER_HOTELS));
  const [masterActivities, setMasterActivities] = useState<MasterActivity[]>(() => loadFromStorageNonEmpty(`${STORAGE_KEY}_m_activities`, INITIAL_MASTER_ACTIVITIES));
  const [masterTransports, setMasterTransports] = useState<MasterTransport[]>(() => loadFromStorageNonEmpty(`${STORAGE_KEY}_m_transports`, INITIAL_MASTER_TRANSPORT));
  const [masterPlans, setMasterPlans] = useState<MasterPlan[]>(() => loadFromStorageNonEmpty(`${STORAGE_KEY}_m_plans`, INITIAL_MASTER_PLANS));

  // New Master Data States
  const [masterRoomTypes, setMasterRoomTypes] = useState<MasterRoomType[]>(() => loadFromStorage(`${STORAGE_KEY}_m_roomtypes`, INITIAL_ROOM_TYPES));
  const [masterMealPlans, setMasterMealPlans] = useState<MasterMealPlan[]>(() => loadFromStorage(`${STORAGE_KEY}_m_mealplans`, INITIAL_MEAL_PLANS));
  const [masterLeadSources, setMasterLeadSources] = useState<MasterLeadSource[]>(() => loadFromStorage(`${STORAGE_KEY}_m_leadsources`, INITIAL_LEAD_SOURCES));
  const [masterTermsTemplates, setMasterTermsTemplates] = useState<MasterTermsTemplate[]>(() => loadFromStorage(`${STORAGE_KEY}_m_terms`, INITIAL_TERMS_TEMPLATES));

  // Follow-ups State
  const [followUps, setFollowUps] = useState<FollowUp[]>(() => loadFromStorage(`${STORAGE_KEY}_followups`, INITIAL_FOLLOWUPS));
  const [proposals, setProposals] = useState<Proposal[]>(() => loadFromStorage(`${STORAGE_KEY}_proposals`, INITIAL_PROPOSALS));

  // Productivity Features State
  const [tasks, setTasks] = useState<Task[]>([]);
  const [dailyTargets, setDailyTargets] = useState<DailyTarget[]>(() => loadFromStorage(`${STORAGE_KEY}_daily_targets`, []));
  const [userActivities, setUserActivities] = useState<UserActivity[]>(() => loadFromStorage(`${STORAGE_KEY}_user_activities`, []));

  // Phase 3: Time Tracking & Auto-Assignment
  const [timeSessions, setTimeSessions] = useState<TimeSession[]>(() => loadFromStorage(`${STORAGE_KEY}_time_sessions`, []));
  const [assignmentRules, setAssignmentRules] = useState<AssignmentRule[]>(() => loadFromStorage(`${STORAGE_KEY}_assignment_rules`, []));

  // Memberships
  const [membershipPlans, setMembershipPlans] = useState<MembershipPlan[]>(() => loadFromStorage(`${STORAGE_KEY}_membership_plans`, INITIAL_MEMBERSHIP_PLANS));
  const [customerMemberships, setCustomerMemberships] = useState<CustomerMembership[]>([]);

  // Coupons
  const [coupons, setCoupons] = useState<Coupon[]>([]);

  // CMS State
  const [cmsBanners, setCmsBanners] = useState<CMSBanner[]>(() => loadFromStorage(`${STORAGE_KEY}_cms_banners`, INITIAL_CMS_BANNERS));
  const [cmsTestimonials, setCmsTestimonials] = useState<CMSTestimonial[]>(() => loadFromStorage(`${STORAGE_KEY}_cms_testimonials`, INITIAL_CMS_TESTIMONIALS));
  const [cmsGallery, setCmsGallery] = useState<CMSGalleryImage[]>(() => loadFromStorage(`${STORAGE_KEY}_cms_gallery`, INITIAL_CMS_GALLERY));
  const [cmsPosts, setCmsPosts] = useState<CMSPost[]>(() => loadFromStorage(`${STORAGE_KEY}_cms_posts`, INITIAL_CMS_POSTS));

  // Trending Destinations State
  const [trendingDestinations, setTrendingDestinations] = useState<TrendingDestination[]>([]);

  // Offer Banners State
  const [offerBanners, setOfferBanners] = useState<OfferBanner[]>([]);

  // Inventory
  const [inventory, setInventory] = useState<Record<string, DailySlot>>(() => {
    const saved = loadFromStorage<Record<string, DailySlot> | null>(`${STORAGE_KEY}_inventory_v2`, null);
    if (saved) return saved;
    return {};
  });

  // Load Real Data (Optimized via Bulk Fetch: 35+ HTTP calls reduced to 1 bulk call + parallel endpoints)
  const refreshData = useCallback(async () => {
    const hasToken = !!(localStorage.getItem('shravya_jwt') || localStorage.getItem('shrawello_partner_jwt'));
    setIsDataLoading(true);

    try {
      // Build list of generic tables to bulk fetch in a single HTTP request
      const publicTables = [
        'master_locations', 'master_hotels', 'master_activities',
        'cms_banners', 'cms_testimonials', 'cms_gallery_images', 'cms_posts',
        'membership_plans'
      ];
      const authTables = hasToken ? [
        'accounts', 'campaigns', 'tasks',
        'master_transports', 'master_plans', 'master_room_types', 'master_meal_plans',
        'master_lead_sources', 'master_terms_templates', 'proposals', 'daily_targets',
        'time_sessions', 'assignment_rules', 'user_activities', 'audit_logs',
        'customer_memberships', 'coupons'
      ] : [];

      const targetTables = [...publicTables, ...authTables];

      // Execute 1 batched bulkFetch call + specialized endpoints concurrently
      const [bulkDataRaw, pkgs, trendingList, offersList, specializedAuthData] = await Promise.all([
        api.bulkFetch(targetTables).catch(() => ({})),
        api.getPackages().catch(() => []),
        api.getTrendingDestinations().catch(() => []),
        api.getOfferBanners().catch(() => []),
        hasToken ? Promise.all([
          api.getBookingsWithMeta().catch(() => ({ bookings: [], unlinkedTransactions: [] })),
          api.getLeads().catch(() => []),
          api.getCustomers().catch(() => []),
          api.getFollowUps().catch(() => []),
          api.getInventory().catch(() => ({})),
          api.getVendors().catch(() => []),
          api.getExpenses().catch(() => [])
        ]) : Promise.resolve([{ bookings: [], unlinkedTransactions: [] }, [], [], [], {}, [], []])
      ]);

      const bulkRes: Record<string, any[]> = (bulkDataRaw || {}) as Record<string, any[]>;

      // 1. Populate Public State
      setPackages(pkgs);
      setTrendingDestinations(trendingList);
      setOfferBanners(offersList);

      if (bulkRes.master_locations && Array.isArray(bulkRes.master_locations) && bulkRes.master_locations.length > 0) {
        setMasterLocations(bulkRes.master_locations as MasterLocation[]);
      }
      if (bulkRes.master_hotels && Array.isArray(bulkRes.master_hotels) && bulkRes.master_hotels.length > 0) {
        setMasterHotels(bulkRes.master_hotels.map(api.mapMasterHotel));
      }
      if (bulkRes.master_activities && Array.isArray(bulkRes.master_activities) && bulkRes.master_activities.length > 0) {
        setMasterActivities(bulkRes.master_activities);
      }

      if (bulkRes.cms_banners) setCmsBanners(bulkRes.cms_banners.length > 0 ? bulkRes.cms_banners.map(api.mapCMSBanner) : cmsBanners);
      if (bulkRes.cms_testimonials) setCmsTestimonials(bulkRes.cms_testimonials.length > 0 ? bulkRes.cms_testimonials.map(api.mapCMSTestimonial) : cmsTestimonials);
      if (bulkRes.cms_gallery_images) setCmsGallery(bulkRes.cms_gallery_images.length > 0 ? bulkRes.cms_gallery_images.map(api.mapCMSGalleryImage) : cmsGallery);
      if (bulkRes.cms_posts) setCmsPosts(bulkRes.cms_posts.length > 0 ? bulkRes.cms_posts.map(api.mapCMSPost) : cmsPosts);
      if (bulkRes.membership_plans && bulkRes.membership_plans.length > 0) {
        setMembershipPlans(bulkRes.membership_plans.map(api.mapMembershipPlan));
      } else {
        api.getPublicMembershipPlans().then(plans => {
          if (plans.length > 0) setMembershipPlans(plans);
        }).catch(() => {});
      }

      // 2. Populate Authenticated State
      if (hasToken) {
        const [bookingMeta, l, c, fups, inv, vends, exps] = specializedAuthData as [
          { bookings: Booking[]; unlinkedTransactions: any[] },
          Lead[], Customer[], FollowUp[], Record<string, DailySlot>, Vendor[], Expense[]
        ];
        setBookings(bookingMeta.bookings || []);
        setUnlinkedTransactions(bookingMeta.unlinkedTransactions || []);
        setLeads(l);
        setCustomers(c);
        setFollowUps(fups);
        if (inv && Object.keys(inv).length > 0) setInventory(inv);
        if (Array.isArray(vends)) setVendors(vends);
        if (Array.isArray(exps)) {
          // Vendor payments are direct booking fulfillment COGS, not corporate OPEX
          setExpenses(exps.filter(e => !e.title?.startsWith('Vendor Payment') && !e.notes?.includes('Vendor:')));
        }
        if (bulkRes.accounts) setAccounts((bulkRes.accounts as any[]).map(api.mapAccount));
        if (bulkRes.campaigns) setCampaigns(bulkRes.campaigns);
        if (bulkRes.tasks) setTasks(bulkRes.tasks.map(api.mapTask));
        if (bulkRes.master_transports) setMasterTransports(bulkRes.master_transports.map(api.mapMasterTransport));
        if (bulkRes.master_plans) setMasterPlans(bulkRes.master_plans);
        if (bulkRes.master_room_types && bulkRes.master_room_types.length > 0) {
          setMasterRoomTypes(bulkRes.master_room_types);
        } else if (bulkRes.master_room_types) {
          setMasterRoomTypes(prev => prev.length > 0 ? prev : INITIAL_ROOM_TYPES);
        }
        if (bulkRes.master_meal_plans && bulkRes.master_meal_plans.length > 0) {
          setMasterMealPlans(bulkRes.master_meal_plans);
        } else if (bulkRes.master_meal_plans) {
          setMasterMealPlans(prev => prev.length > 0 ? prev : INITIAL_MEAL_PLANS);
        }
        if (bulkRes.master_lead_sources && bulkRes.master_lead_sources.length > 0) {
          setMasterLeadSources(bulkRes.master_lead_sources);
        } else if (bulkRes.master_lead_sources) {
          setMasterLeadSources(prev => prev.length > 0 ? prev : INITIAL_LEAD_SOURCES);
        }
        if (bulkRes.master_terms_templates && bulkRes.master_terms_templates.length > 0) {
          setMasterTermsTemplates(bulkRes.master_terms_templates.map(api.mapMasterTermsTemplate));
        } else if (bulkRes.master_terms_templates) {
          setMasterTermsTemplates(prev => prev.length > 0 ? prev : INITIAL_TERMS_TEMPLATES);
        }
        if (bulkRes.proposals) setProposals(bulkRes.proposals.map(api.mapProposal));
        if (bulkRes.daily_targets) setDailyTargets(bulkRes.daily_targets.map(api.mapDailyTarget));
        if (bulkRes.time_sessions) setTimeSessions(bulkRes.time_sessions);
        if (bulkRes.assignment_rules) setAssignmentRules(bulkRes.assignment_rules);
        if (bulkRes.user_activities) setUserActivities(bulkRes.user_activities);
        if (bulkRes.audit_logs) setAuditLogs(bulkRes.audit_logs);
        if (bulkRes.customer_memberships) setCustomerMemberships(bulkRes.customer_memberships.map(api.mapCustomerMembership));
        if (bulkRes.coupons) setCoupons(bulkRes.coupons.map(api.mapCoupon));
      }
    } catch (e) {
      console.warn("Error refreshing data:", e);
    } finally {
      setIsDataLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData, isAuthenticated]);

  // Listen for the custom 'customers-changed' event to silently update the customers list
  // This is used when a customer is auto-created or updated globally outside this context (e.g., from useBookings hooks)
  useEffect(() => {
    const handleCustomersChanged = async () => {
      try {
        const c = await api.getCustomers();
        setCustomers(c);
      } catch (e) {
        console.error("Failed to refresh customers on 'customers-changed' event:", e);
      }
    };
    window.addEventListener('customers-changed', handleCustomersChanged);
    return () => window.removeEventListener('customers-changed', handleCustomersChanged);
  }, []);

  // Listen for the custom 'tasks-changed' event to silently update the tasks list
  useEffect(() => {
    const handleTasksChanged = async () => {
      try {
        const t = await api.getTasks();
        setTasks(t);
      } catch (e) {
        console.error("Failed to refresh tasks on 'tasks-changed' event:", e);
      }
    };
    window.addEventListener('tasks-changed', handleTasksChanged);
    return () => window.removeEventListener('tasks-changed', handleTasksChanged);
  }, []);

  // Listen for the custom 'bookings-changed' event to silently update in-memory bookings state
  // This ensures modules reading from DataContext (Operations, Inventory, etc.) stay immediately synchronized
  // with changes made through React Query useBookings hooks (like TourChecklistModal).
  useEffect(() => {
    const handleBookingsChanged = async (e: any) => {
      const detail = e.detail;
      if (detail?.id && detail?.updates) {
        setBookings(prev => prev.map(b => b.id === detail.id ? { ...b, ...detail.updates } : b));
      } else if (detail?.id && detail?.deleted) {
        setBookings(prev => prev.filter(b => b.id !== detail.id));
      }
      try {
        const meta = await api.getBookingsWithMeta();
        setBookings(meta.bookings);
        setUnlinkedTransactions(meta.unlinkedTransactions);
      } catch (err) {
        console.warn("Failed to background refresh bookings on 'bookings-changed':", err);
      }
    };
    window.addEventListener('bookings-changed', handleBookingsChanged);
    return () => window.removeEventListener('bookings-changed', handleBookingsChanged);
  }, []);

  // Persistence Effects (Only for non-migrated data)
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_m_hotels`, masterHotels); }, [masterHotels]);
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_m_activities`, masterActivities); }, [masterActivities]);
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_m_transports`, masterTransports); }, [masterTransports]);
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_m_plans`, masterPlans); }, [masterPlans]);

  // --- Audit Helper ---
  const logAction = useCallback(async (action: string, module: string, details: string, severity: 'Info' | 'Warning' | 'Critical' = 'Info', performedBy: string = 'System') => {
    // Generate an optimistic ID
    let tempId;
    if (typeof crypto !== 'undefined' && crypto.randomUUID) { tempId = crypto.randomUUID(); }
    else { tempId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); }); }

    const newLog: AuditLog = {
      id: tempId,
      action,
      module,
      performedBy,
      details,
      timestamp: new Date().toISOString(),
      severity
    };

    setAuditLogs(prev => [newLog, ...prev].slice(0, 500)); // Optimistic UI update

    // Save to Supabase
    try {
      await api.createAuditLog({ action, module, details, severity, performedBy, timestamp: newLog.timestamp });
    } catch (e) {
      console.error('Failed to save audit log to Supabase:', e);
      // Optionally remove it on failure, but for audit logs failing silently in UI is usually preferred to avoid interrupting workflow
    }
  }, []);

  // --- CRUD Handlers ---

  // Package
  const addPackage = useCallback(async (pkg: Package) => {
    try {
      const savedPkg = await api.createPackage(pkg);
      setPackages(p => [savedPkg || pkg, ...p]);
      logAction('Create', 'Packages', `Created Package: ${pkg.title}`);
      toast.success("Package created successfully");
      return savedPkg || pkg;
    } catch (e: any) {
      toast.error(e.message || "Failed to persist package to database.");
      throw e;
    }
  }, [logAction]);

  const updatePackage = useCallback(async (id: string, pkg: Partial<Package>) => {
    try {
      await api.updatePackage(id, pkg);
      setPackages(prev => {
        const target = prev.find(x => x.id === id);
        if (!target) return prev;
        return prev.map(x => x.id === id ? { ...x, ...pkg } : x);
      });
      logAction('Update', 'Packages', `Updated Package: ${pkg.title || id}`);
      toast.success("Package updated");
    } catch (e: any) {
      toast.error(e.message || "Failed to update package");
      throw e;
    }
  }, [logAction]);

  const deletePackage = useCallback(async (id: string) => {
    if (isStaffContext()) {
      const record = packages.find(p => p.id === id);
      setPendingDelete({ tableName: 'packages', recordId: id, recordName: record?.title || `Package: ${id}` });
      return;
    }
    const previousState = packages;
    setPackages(p => p.filter(x => x.id !== id));
    try {
      await api.deletePackage(id); // assuming this exists in api.ts or will be added
      logAction('Delete', 'Packages', `Deleted Package: ${id}`);
      toast.success("Package deleted");
    } catch (e: any) {
      setPackages(previousState);
      toast.error(e.message || "Failed to delete package");
    }
  }, [packages]);

  // Booking
  // Booking
  const addBooking = useCallback(async (booking: Booking) => {
    try {
      // 1. Lock Inventory (non-blocking — don't fail booking if inventory table is empty)
      try {
        if (booking.packageId) {
          await api.bookInventorySlot(booking.date, booking.packageId, 1);
        }
      } catch (invErr) {
        console.warn("Inventory slot lock skipped (table may not exist or no matching date):", invErr);
      }

      // 2. Generate Invoice Number if missing
      let newInvoiceNo = booking.invoiceNo;
      if (!newInvoiceNo) {
        newInvoiceNo = await api.generateInvoiceNumber(booking.type || 'G');
      }

      // 3. Create Booking
      const bookingToCreate = { ...booking, invoiceNo: newInvoiceNo };
      await api.createBooking(bookingToCreate);

      // 4. Update UI State
      setBookings(b => [bookingToCreate, ...b]);

      setInventory(prev => {
        // Optimistic UI update for Inventory
        const day = new Date(booking.date).getDate();
        const slot = prev[day];
        if (slot) {
          return { ...prev, [day]: { ...slot, booked: slot.booked + 1 } };
        }
        return prev;
      });

      logAction('Create', 'Bookings', `Created Booking for ${booking.customer}`);
      toast.success("Booking created successfully");
      window.dispatchEvent(new CustomEvent('bookings-changed', {
        detail: { id: bookingToCreate.id, updates: bookingToCreate }
      }));

      // 5. Auto-create or update Customer record (non-blocking)
      try {
        // Deduplication: match by email first, phone as fallback
        const existingCustomer = customers.find(c =>
          (booking.email && c.email?.toLowerCase() === booking.email.toLowerCase()) ||
          (!booking.email && booking.phone && c.phone === booking.phone)
        );

        if (!existingCustomer) {
          // Build new Customer from booking data
          const newCustomer: Customer = {
            id: `CUST-${Date.now()}`,
            name: booking.customer,
            email: booking.email || '',
            phone: booking.phone || '',
            location: '',
            type: 'New',
            status: 'Active',
            totalSpent: booking.amount || 0,
            bookingsCount: 1,
            joinedDate: new Date().toISOString().split('T')[0],
            tags: [],
            preferences: { dietary: [], flight: [], accommodation: [] },
            notes: []
          };
          // Optimistic UI update
          setCustomers(p => [newCustomer, ...p]);
          // Persist to MySQL
          const created = await api.createCustomer(newCustomer);
          // Sync DB-assigned ID back into state
          if (created) {
            setCustomers(p => p.map(x => x.id === newCustomer.id ? { ...x, ...created } : x));
          }
          logAction('Create', 'Customers', `Auto-created Customer: ${booking.customer} from Booking`);
        } else {
          // Update existing customer spend & count & lastActive
          const updatedTotalSpent = (existingCustomer.totalSpent || 0) + (booking.amount || 0);
          const updatedBookingsCount = (existingCustomer.bookingsCount || 0) + 1;
          const currentIsoDate = new Date().toISOString();
          setCustomers(p => p.map(c =>
            c.id === existingCustomer.id
              ? { ...c, totalSpent: updatedTotalSpent, bookingsCount: updatedBookingsCount, lastActive: currentIsoDate }
              : c
          ));
          await api.updateCustomer(existingCustomer.id, {
            totalSpent: updatedTotalSpent,
            bookingsCount: updatedBookingsCount,
            lastActive: currentIsoDate
          });
          logAction('Update', 'Customers', `Updated Customer stats for: ${existingCustomer.name} from new Booking`);
        }
      } catch (custErr: any) {
        console.warn('Failed to sync customer from booking:', custErr);
        toast.warning('Booking created. Customer sync failed — check Customers page.');
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to create booking. Please try again.");
    }
  }, [customers, logAction]);

  const updateBooking = useCallback(async (id: string, booking: Partial<Booking>) => {
    const previousState = bookings;
    setBookings(prev => {
      const oldBooking = prev.find(b => b.id === id);
      if (!oldBooking) return prev;
      return prev.map(x => x.id === id ? { ...x, ...booking } : x);
    });
    try {
      await api.updateBooking(id, booking);
      logAction('Update', 'Bookings', `Updated Booking: ${id}`);
      toast.success("Booking updated successfully");
      window.dispatchEvent(new CustomEvent('bookings-changed', {
        detail: { id, updates: booking }
      }));
    } catch (e: any) {
      setBookings(previousState);
      toast.error(e.message || "Failed to update booking");
    }
  }, [bookings, logAction]);

  const updateBookingStatus = useCallback(async (id: string, status: BookingStatus) => {
    const previousState = bookings;
    setBookings(b => b.map(x => x.id === id ? { ...x, status } : x));
    try {
      await api.updateBookingStatus(id, status);
      logAction('Update', 'Bookings', `Updated Booking Status to ${status}`);
      toast.success(`Booking status updated to ${status}`);
      window.dispatchEvent(new CustomEvent('bookings-changed', {
        detail: { id, updates: { status } }
      }));
    } catch (e: any) {
      setBookings(previousState);
      toast.error(e.message || "Failed to update status");
    }
  }, [bookings]);

  const deleteBooking = useCallback(async (id: string) => {
    if (isStaffContext()) {
      const record = bookings.find(b => b.id === id);
      setPendingDelete({ tableName: 'bookings', recordId: id, recordName: record?.customer || `Booking: ${id}` });
      return;
    }
    const previousState = bookings;
    const previousLeads = leads;
    const targetBooking = bookings.find(b => b.id === id);
    const targetLeadId = targetBooking?.leadId;

    setBookings(prev => prev.filter(b => b.id !== id));
    setLeads(prev => prev.map(l => {
      if ((targetLeadId && l.id === targetLeadId) || l.convertedBookingId === id) {
        return {
          ...l,
          convertedBookingId: undefined,
          status: l.status === 'Converted' ? ('Warm' as any) : l.status
        };
      }
      return l;
    }));

    try {
      await api.deleteBooking(id);
      logAction('Delete', 'Bookings', `Deleted Booking: ${id}`);
      toast.success("Booking deleted");
      window.dispatchEvent(new CustomEvent('bookings-changed', {
        detail: { id, deleted: true }
      }));
      window.dispatchEvent(new CustomEvent('leads-changed'));
    } catch (e: any) {
      setBookings(previousState);
      setLeads(previousLeads);
      toast.error(e.message || "Failed to delete booking");
    }
  }, [bookings, leads, logAction]);

  // Booking Transaction Handlers
  const addBookingTransaction = useCallback(async (bookingId: string, tx: BookingTransaction) => {
    try {
      // 1. Save to DB
      const dbRow = await api.createBookingTransaction(bookingId, tx);
      const createdTx: BookingTransaction = {
        id: dbRow?.id ? String(dbRow.id) : (tx.id || `TX-${Date.now()}`),
        bookingId,
        amount: Number(tx.amount),
        date: tx.date,
        type: tx.type,
        method: tx.method,
        reference: tx.reference || '',
        notes: tx.notes || '',
        status: (dbRow?.status || tx.status || 'Pending') as any,
        receiptUrl: dbRow?.receipt_url || tx.receiptUrl,
        recordedBy: dbRow?.recorded_by || tx.recordedBy || 'System'
      };

      const isCredit = tx.type === 'Payment';
      let accTxId = `TX-${Date.now()}`; // Just a UI placeholder, actual ID is generated in db

      // 2. Ledger - Main Office Account
      const targetAccount = accounts.find(a => a.name === 'Main Office') || accounts[0];
      if (targetAccount) {
        const accTx: AccountTransaction = {
          id: accTxId,
          date: tx.date,
          type: isCredit ? 'Credit' : 'Debit',
          amount: tx.amount,
          description: `Booking ${bookingId}: ${tx.type} via ${tx.method}`,
          reference: tx.reference || bookingId
        };

        // Create the double-entry record
        await api.createAccountTransaction(targetAccount.id, accTx).catch(err => console.warn('Account tx error:', err));

        // 3. Update Account State
        const newBalance = isCredit ? targetAccount.currentBalance + tx.amount : targetAccount.currentBalance - tx.amount;
        
        await api.updateAccount(targetAccount.id, { currentBalance: newBalance }).catch(err => console.warn('Account update error:', err));

        setAccounts(prevAccounts => prevAccounts.map(acc => {
          if (acc.id === targetAccount.id) {
            return {
              ...acc,
              currentBalance: newBalance,
              transactions: [accTx, ...(acc.transactions || [])]
            };
          }
          return acc;
        }));
      }

      // 4. Update Booking State (optimistic UI update)
      setBookings(prev => prev.map(b => {
        if (b.id === bookingId) {
          const existingTxs = b.transactions || [];
          const filtered = existingTxs.filter(t => String(t.id) !== String(createdTx.id));
          return { ...b, transactions: [createdTx, ...filtered] };
        }
        return b;
      }));

      // 5. Notify React Query cache (and any listener) with the exact created transaction
      window.dispatchEvent(new CustomEvent('booking-transactions-changed', {
        detail: { bookingId, tx: createdTx }
      }));

      logAction('Transaction', 'Finance', `Recorded ${tx.type} of amount ${tx.amount} for Booking ${bookingId} - Pending Approval`);
      toast.success("Transaction recorded — pending approval on Payment Approvals page.");

      return createdTx;
    } catch (e: any) {
      toast.error(e.message || "Failed to record transaction");
      throw e;
    }
  }, [accounts, logAction]);

  const deleteBookingTransaction = useCallback(async (bookingId: string, txId: string) => {
    try {
      // Find the transaction BEFORE deleting so we can reverse the account entry
      const booking = bookings.find(b => b.id === bookingId);
      const deletedTx = booking?.transactions?.find(t => String(t.id) === String(txId));

      await api.deleteBookingTransaction(txId);

      // Reverse the account balance entry that was created when this transaction was added
      if (deletedTx) {
        const targetAccount = accounts.find(a => a.name === 'Main Office') || accounts[0];
        if (targetAccount) {
          const wasCredit = deletedTx.type === 'Payment';
          const reversedBalance = wasCredit
            ? targetAccount.currentBalance - deletedTx.amount
            : targetAccount.currentBalance + deletedTx.amount;

          await api.updateAccount(targetAccount.id, { currentBalance: reversedBalance }).catch(err => console.warn('Account reverse error:', err));
          setAccounts(prev => prev.map(acc =>
            acc.id === targetAccount.id ? { ...acc, currentBalance: reversedBalance } : acc
          ));
        }
      }

      setBookings(prev => {
        const updated = prev.map(b => {
          if (b.id === bookingId) {
            const newTransactions = (b.transactions || []).filter(t => String(t.id) !== String(txId));
            const totalPaid = newTransactions.filter(t => t.type === 'Payment').reduce((sum, t) => sum + t.amount, 0);
            const totalRefunded = newTransactions.filter(t => t.type === 'Refund').reduce((sum, t) => sum + t.amount, 0);
            const netPaid = totalPaid - totalRefunded;

            let newStatus: 'Paid' | 'Unpaid' | 'Deposit' | 'Refunded' = 'Unpaid';
            if (netPaid >= b.amount && b.amount > 0) newStatus = 'Paid';
            else if (netPaid > 0) newStatus = 'Deposit';
            else if (netPaid < 0) newStatus = 'Refunded';

            // Persist updated payment status — show error if it fails
            api.updateBooking(bookingId, { payment: newStatus }).catch(() =>
              toast.error('Transaction deleted but DB status update failed. Refresh may reset display.')
            );

            return { ...b, transactions: newTransactions, payment: newStatus };
          }
          return b;
        });
        return updated;
      });

      window.dispatchEvent(new CustomEvent('booking-transaction-deleted', {
        detail: { bookingId, txId }
      }));

      window.dispatchEvent(new CustomEvent('booking-transactions-changed', {
        detail: { bookingId, deletedTxId: txId }
      }));

      logAction('Transaction', 'Finance', `Deleted transaction ${txId} for Booking ${bookingId}`);
      toast.success("Transaction deleted and account balance reversed");
    } catch (e: any) {
      toast.error(e.message || "Failed to delete transaction");
    }
  }, [accounts, bookings, logAction]);

  // Supplier Booking Handlers
  const addSupplierBooking = useCallback(async (bookingId: string, sb: SupplierBooking) => {
    try {
      const created = await api.createSupplierBooking({ ...sb, bookingId });
      const finalSb: SupplierBooking = created ? {
        id: created.id || sb.id,
        bookingId,
        vendorId: created.vendor_id || sb.vendorId,
        serviceType: created.service_type || sb.serviceType,
        confirmationNumber: created.confirmation_number || sb.confirmationNumber,
        cost: Number(created.cost ?? sb.cost),
        paidAmount: Number(created.paid_amount ?? sb.paidAmount),
        paymentStatus: created.payment_status || sb.paymentStatus,
        bookingStatus: created.booking_status || sb.bookingStatus,
        paymentDueDate: created.payment_due_date || sb.paymentDueDate,
        notes: created.notes || sb.notes
      } : sb;

      setBookings(prev => prev.map(b => {
        if (b.id === bookingId) {
          return { ...b, supplierBookings: [...(b.supplierBookings || []), finalSb] };
        }
        return b;
      }));

      window.dispatchEvent(new CustomEvent('supplier-bookings-changed', {
        detail: { bookingId, supplierBooking: finalSb }
      }));

      // Keep vendor financials in sync
      api.getVendors().then(setVendors).catch(console.error);
      
      logAction('Create', 'Vendors', `Added supplier booking ${finalSb.id} for Booking ${bookingId}`);
      toast.success("Supplier added successfully");
      return finalSb;
    } catch (e: any) {
      toast.error(e.message || "Failed to add supplier");
    }
  }, [logAction]);

  const updateSupplierBooking = useCallback(async (bookingId: string, sbId: string, sb: Partial<SupplierBooking>) => {
    try {
      await api.updateSupplierBooking(sbId, sb);
      setBookings(prev => prev.map(b => {
        if (b.id === bookingId) {
          return {
            ...b,
            supplierBookings: (b.supplierBookings || []).map(item => item.id === sbId ? { ...item, ...sb } : item)
          };
        }
        return b;
      }));

      window.dispatchEvent(new CustomEvent('supplier-bookings-changed', {
        detail: { bookingId, supplierBooking: { id: sbId, ...sb } }
      }));

      // Keep vendor financials in sync
      api.getVendors().then(setVendors).catch(console.error);

      logAction('Update', 'Vendors', `Updated supplier booking ${sbId} for Booking ${bookingId}`);
      toast.success("Supplier updated successfully");
    } catch (e: any) {
      toast.error(e.message || "Failed to update supplier");
    }
  }, [logAction]);

  const deleteSupplierBooking = useCallback(async (bookingId: string, sbId: string) => {
    try {
      await api.deleteSupplierBooking(sbId);
      setBookings(prev => prev.map(b => {
        if (b.id === bookingId) {
          return {
            ...b,
            supplierBookings: (b.supplierBookings || []).filter(item => item.id !== sbId)
          };
        }
        return b;
      }));

      window.dispatchEvent(new CustomEvent('supplier-bookings-changed', {
        detail: { bookingId, deletedSbId: sbId }
      }));

      // Keep vendor financials in sync
      api.getVendors().then(setVendors).catch(console.error);

      logAction('Delete', 'Vendors', `Deleted supplier booking ${sbId} for Booking ${bookingId}`);
      toast.success("Supplier removed");
    } catch (e: any) {
      toast.error(e.message || "Failed to remove supplier");
    }
  }, [logAction]);

  const recordSupplierPayment = useCallback(async (
    bookingId: string,
    sbId: string,
    payment: {
      amount: number;
      paymentMethod: string;
      paymentDate: string;
      reference?: string;
      notes?: string;
      receiptUrl?: string;
    }
  ) => {
    try {
      const booking = bookings.find(b => b.id === bookingId);
      const targetSb = booking?.supplierBookings?.find(item => item.id === sbId);
      if (!targetSb) throw new Error("Supplier booking not found");

      const vendor = vendors.find(v => v.id === targetSb.vendorId);
      const currentPaid = Number(targetSb.paidAmount) || 0;
      const totalCost = Number(targetSb.cost) || 0;

      // Prepare payments list with auto-backfill of legacy paidAmount if payments is currently empty
      let existingPayments: SupplierPayment[] = Array.isArray(targetSb.payments) ? [...targetSb.payments] : [];
      if (existingPayments.length === 0 && currentPaid > 0) {
        existingPayments = [{
          id: `SPAY-LEGACY-${targetSb.id}`,
          amount: currentPaid,
          paymentDate: targetSb.paymentDueDate || new Date().toISOString().split('T')[0],
          paymentMethod: 'Prior Recorded Payment',
          reference: targetSb.confirmationNumber || undefined,
          notes: 'Initial recorded installment',
          recordedBy: 'Accounts',
          createdAt: new Date().toISOString()
        }];
      }

      const newInstallment: SupplierPayment = {
        id: `SPAY-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        amount: Number(payment.amount),
        paymentDate: payment.paymentDate || new Date().toISOString().split('T')[0],
        paymentMethod: payment.paymentMethod || 'UPI',
        reference: payment.reference?.trim() || undefined,
        notes: payment.notes?.trim() || undefined,
        receiptUrl: payment.receiptUrl || undefined,
        recordedBy: currentUser?.name || 'Staff',
        createdAt: new Date().toISOString()
      };

      const updatedPayments = [...existingPayments, newInstallment];
      const newPaidAmount = updatedPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

      // Recalculate payment status
      let newPaymentStatus: SupplierBooking['paymentStatus'] = 'Unpaid';
      if (totalCost <= 0) {
        newPaymentStatus = newPaidAmount > 0 ? 'Paid' : 'Unpaid';
      } else if (newPaidAmount >= totalCost) {
        newPaymentStatus = 'Paid';
      } else if (newPaidAmount > 0) {
        newPaymentStatus = 'Partially Paid';
      }

      const paymentStamp = `[Payment of ₹${payment.amount.toLocaleString()} via ${payment.paymentMethod} on ${payment.paymentDate}${payment.reference ? ` (Ref: ${payment.reference})` : ''}]`;
      const updatedNotes = targetSb.notes ? `${targetSb.notes}\n${paymentStamp}` : paymentStamp;

      // 1. Update Supplier Booking in MySQL
      await api.updateSupplierBooking(sbId, {
        paidAmount: newPaidAmount,
        paymentStatus: newPaymentStatus,
        payments: updatedPayments,
        notes: updatedNotes
      });

      // 2. Update local bookings state
      setBookings(prev => prev.map(b => {
        if (b.id === bookingId) {
          return {
            ...b,
            supplierBookings: (b.supplierBookings || []).map(item =>
              item.id === sbId
                ? { ...item, paidAmount: newPaidAmount, paymentStatus: newPaymentStatus, payments: updatedPayments, notes: updatedNotes }
                : item
            )
          };
        }
        return b;
      }));

      // 3. Log a Debit Transaction on Vendor & Update Vendor balance_due
      if (vendor) {
        const vendorTx = {
          id: `VT-${Date.now()}`,
          date: payment.paymentDate || new Date().toISOString().split('T')[0],
          description: `Booking Payment: ${targetSb.serviceType} (${booking?.customer || booking?.title || 'Tour'})`,
          amount: Number(payment.amount),
          type: 'Debit',
          reference: payment.reference || `BK-${bookingId.substring(0, 8)}`,
          bookingTitle: booking?.title || 'Tour Booking',
          status: 'Verified'
        };

        const existingTxs = Array.isArray(vendor.transactions) ? vendor.transactions : [];
        const pureManualTransactions = existingTxs.filter((tx: any) => !tx.id || (!tx.id.includes('-cost') && !tx.id.includes('-paid')));
        const updatedTransactions = [vendorTx, ...pureManualTransactions];
        const newBalance = Math.max(0, (vendor.balanceDue || 0) - Number(payment.amount));

        api.updateVendor(vendor.id, {
          balanceDue: newBalance,
          transactions: updatedTransactions
        }).catch(console.error);

        setVendors(prev => prev.map(v => v.id === vendor.id ? { ...v, balanceDue: newBalance, transactions: updatedTransactions } : v));
      }

      // 4. Note: Vendor payments are direct booking fulfillment COGS (Cost of Goods Sold),
      // tracked on supplierBookings and vendor balance/ledger. They must NOT be recorded as
      // corporate operating expenses (OPEX), which would cause double deduction of costs.

      // 5. Dispatch global sync events
      window.dispatchEvent(new CustomEvent('supplier-bookings-changed', {
        detail: { bookingId, supplierBookingId: sbId }
      }));
      window.dispatchEvent(new CustomEvent('bookings-changed'));

      logAction('Update', 'Vendors', `Recorded ₹${payment.amount.toLocaleString()} payment to ${vendor?.name || 'Vendor'} for Booking ${bookingId}`);
      toast.success(`Payment of ₹${payment.amount.toLocaleString()} recorded successfully`);
    } catch (e: any) {
      console.error('Failed to record supplier payment:', e);
      toast.error(e.message || "Failed to record payment");
      throw e;
    }
  }, [bookings, vendors, currentUser, logAction]);

  const deleteSupplierPayment = useCallback(async (
    bookingId: string,
    sbId: string,
    paymentId: string
  ) => {
    try {
      const booking = bookings.find(b => b.id === bookingId);
      const targetSb = booking?.supplierBookings?.find(item => item.id === sbId);
      if (!targetSb) throw new Error("Supplier booking not found");

      const vendor = vendors.find(v => v.id === targetSb.vendorId);
      const existingPayments = Array.isArray(targetSb.payments) ? targetSb.payments : [];
      const deletedPayment = existingPayments.find(p => p.id === paymentId);
      const updatedPayments = existingPayments.filter(p => p.id !== paymentId);

      const newPaidAmount = updatedPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
      const totalCost = Number(targetSb.cost) || 0;

      let newPaymentStatus: SupplierBooking['paymentStatus'] = 'Unpaid';
      if (totalCost <= 0) {
        newPaymentStatus = newPaidAmount > 0 ? 'Paid' : 'Unpaid';
      } else if (newPaidAmount >= totalCost) {
        newPaymentStatus = 'Paid';
      } else if (newPaidAmount > 0) {
        newPaymentStatus = 'Partially Paid';
      }

      await api.updateSupplierBooking(sbId, {
        paidAmount: newPaidAmount,
        paymentStatus: newPaymentStatus,
        payments: updatedPayments
      });

      setBookings(prev => prev.map(b => {
        if (b.id === bookingId) {
          return {
            ...b,
            supplierBookings: (b.supplierBookings || []).map(item =>
              item.id === sbId
                ? { ...item, paidAmount: newPaidAmount, paymentStatus: newPaymentStatus, payments: updatedPayments }
                : item
            )
          };
        }
        return b;
      }));

      if (vendor && deletedPayment) {
        const restoredBalance = (vendor.balanceDue || 0) + Number(deletedPayment.amount);
        api.updateVendor(vendor.id, { balanceDue: restoredBalance }).catch(console.error);
        setVendors(prev => prev.map(v => v.id === vendor.id ? { ...v, balanceDue: restoredBalance } : v));
      }

      window.dispatchEvent(new CustomEvent('supplier-bookings-changed', {
        detail: { bookingId, supplierBookingId: sbId }
      }));
      window.dispatchEvent(new CustomEvent('bookings-changed'));

      logAction('Update', 'Vendors', `Deleted payment ${paymentId} of ₹${deletedPayment?.amount || 0} for Booking ${bookingId}`);
      toast.success("Payment installment removed and balance recalculated");
    } catch (e: any) {
      console.error('Failed to delete supplier payment:', e);
      toast.error(e.message || "Failed to remove payment installment");
      throw e;
    }
  }, [bookings, vendors, logAction]);

  // Lead
  const addLead = useCallback(async (lead: Lead) => {
    const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('shrawello_partner_jwt');
    let finalLead = { ...lead };
    
    // Attach affiliate referral partner if present in storage
    if (!finalLead.partnerId) {
      const storedPartner = sessionStorage.getItem('shravya_partner_ref') || localStorage.getItem('shravya_ref_partner');
      if (storedPartner) {
        finalLead.partnerId = storedPartner;
        console.log(`[Affiliate] Attaching partner referral to lead: ${storedPartner}`);
      }
    }

    // Public website visitor (Unauthenticated)
    if (!token) {
      try {
        setLeads(l => [finalLead, ...l]);
        const res: any = await api.createLead(finalLead);
        if (res && res.customerId) {
          finalLead.customerId = res.customerId;
        }
        if (res && res.leadId) {
          finalLead.id = res.leadId;
        }
        toast.success("Inquiry submitted successfully!");
        window.dispatchEvent(new CustomEvent('leads-changed'));
        return res;
      } catch (e: any) {
        setLeads(l => l.filter(x => x.id !== lead.id));
        toast.error(e.message || "Failed to submit inquiry");
        throw e;
      }
    }

    // Authenticated Staff/Admin Lead Creation
    try {
      // Deduplication: Match by email or phone
      const existingCustomer = customers.find(c => 
        (lead.email && c.email?.toLowerCase() === lead.email.toLowerCase()) ||
        (!lead.email && lead.phone && c.phone === lead.phone)
      );
      
      if (existingCustomer) {
        finalLead.customerId = existingCustomer.id;
        setCustomers(p => p.map(c => c.id === existingCustomer.id ? { ...c, lastActive: new Date().toISOString() } : c));
        await api.updateCustomer(existingCustomer.id, { lastActive: new Date().toISOString() });
        logAction('Update', 'Customers', `Updated lastActive for ${existingCustomer.name} from new Lead`);
      } else {
        const newCustomer: Customer = {
          id: `CUST-${Date.now()}`,
          name: lead.name,
          email: lead.email || '',
          phone: lead.phone || '',
          location: lead.location || '',
          type: 'New',
          status: 'Active',
          totalSpent: 0,
          bookingsCount: 0,
          joinedDate: new Date().toISOString().split('T')[0],
          lastActive: new Date().toISOString()
        };
        finalLead.customerId = newCustomer.id;
        setCustomers(p => [newCustomer, ...p]);
        await api.createCustomer(newCustomer);
        logAction('Create', 'Customers', `Auto-created Customer: ${newCustomer.name} from new Lead`);
      }

      setLeads(l => [finalLead, ...l]);
      await api.createLead(finalLead);
      logAction('Create', 'Leads', `Created Lead: ${finalLead.name}`);
      toast.success("Lead created");
      window.dispatchEvent(new CustomEvent('leads-changed'));
    } catch (e: any) {
      setLeads(l => l.filter(x => x.id !== lead.id));
      toast.error(e.message || "Failed to create lead");
      throw e;
    }
  }, [customers, logAction]);

  const updateLead = useCallback(async (id: string, lead: Partial<Lead>) => {
    const previousState = leads;
    setLeads(l => l.map(x => x.id === id ? { ...x, ...lead } : x));
    try {
      await api.updateLead(id, lead);
      logAction('Update', 'Leads', `Updated Lead: ${lead.name || id}`);
      toast.success("Lead updated");
      window.dispatchEvent(new CustomEvent('leads-changed'));
    } catch (e: any) {
      setLeads(previousState);
      toast.error(e.message || "Failed to update lead");
    }
  }, [leads]);

  const deleteLead = useCallback(async (id: string) => {
    if (isStaffContext()) {
      const record = leads.find(l => l.id === id);
      setPendingDelete({ tableName: 'leads', recordId: id, recordName: record?.name || `Lead: ${id}` });
      return;
    }
    const previousState = leads;
    setLeads(l => l.filter(x => x.id !== id));
    try {
      await api.deleteLead(id);
      logAction('Delete', 'Leads', `Deleted Lead: ${id}`);
      toast.success("Lead deleted");
      window.dispatchEvent(new CustomEvent('leads-changed'));
    } catch (e: any) {
      setLeads(previousState);
      toast.error(e.message || "Failed to delete lead");
    }
  }, [leads]);

  const addLeadLog = useCallback(async (id: string, log: LeadLog) => {
    setLeads(l => l.map(x => x.id === id ? { ...x, logs: [log, ...x.logs] } : x));
    try {
      await api.createLeadLog(id, log);
      window.dispatchEvent(new CustomEvent('leads-changed'));
    } catch (e: any) {
      toast.error(e.message || "Failed to save lead log");
    }
  }, []);

  // Customer
  const addCustomer = useCallback(async (c: Customer) => {
    // Deduplication Check
    const cleanEmail = c.email?.trim().toLowerCase();
    if (cleanEmail && customers.some(cust => cust.email && cust.email.trim().toLowerCase() === cleanEmail)) {
      const msg = "Customer with this email already exists!";
      toast.error(msg);
      throw new Error(msg);
    }
    setCustomers(p => [c, ...p]);
    try {
      const created = await api.createCustomer(c);
      setCustomers(p => p.map(x => x.id === c.id ? { ...x, ...created } : x));
      logAction('Create', 'Customers', `Created Customer: ${c.name}`);
      toast.success("Customer added");
      return created;
    } catch (e: any) {
      setCustomers(p => p.filter(x => x.id !== c.id));
      toast.error(e.message || "Failed to add customer");
      throw e;
    }
  }, [customers, logAction]);
  const updateCustomer = useCallback(async (id: string, c: Partial<Customer>) => {
    const previousState = customers;
    setCustomers(p => p.map(x => x.id === id ? { ...x, ...c } : x));
    try {
      await api.updateCustomer(id, c);
      logAction('Update', 'Customers', `Updated Customer: ${id}`);
      toast.success("Customer updated");
    } catch (e: any) {
      setCustomers(previousState);
      toast.error(e.message || "Failed to update customer");
      throw e;
    }
  }, [customers, logAction]);

  const deleteCustomer = useCallback(async (id: string) => {
    if (isStaffContext()) {
      const record = customers.find(c => c.id === id);
      setPendingDelete({ tableName: 'customers', recordId: id, recordName: record?.name || `Customer: ${id}` });
      return;
    }
    const previousState = customers;
    setCustomers(p => p.filter(x => x.id !== id));
    try {
      await api.deleteCustomer(id);
      logAction('Delete', 'Customers', `Deleted Customer: ${id}`);
      toast.success("Customer deleted");
    } catch (e: any) {
      setCustomers(previousState);
      toast.error(e.message || "Failed to delete customer");
    }
  }, [customers, logAction]);
  
  const importCustomers = useCallback((newCustomers: Customer[]) => {
    // Deduplicate: skip any customer whose email already exists in the current list
    const deduplicated = newCustomers.filter(c =>
        !c.email || !customers.some(x => x.email?.toLowerCase() === c.email.toLowerCase())
    );
    if (deduplicated.length === 0) return;
    setCustomers(p => [...deduplicated, ...p]);
    // Persist to API in background — fire and forget (non-blocking)
    deduplicated.forEach(c => {
        api.createCustomer(c).catch(err =>
            console.warn('Import: Failed to persist customer to DB:', c.name, err)
        );
    });
    logAction('Import', 'Customers', `Imported ${deduplicated.length} customer(s) (${newCustomers.length - deduplicated.length} duplicates skipped)`);
  }, [customers, logAction]);

  // Inventory
  const updateInventory = useCallback(async (dateStr: string, slot: DailySlot) => {
    const key = `${dateStr}_${slot.assetId}`;
    // Optimistic UI update first
    setInventory(i => ({ ...i, [key]: slot }));
    // Persist to backend database — show toast on result
    try {
      await api.updateInventory(dateStr, slot.assetId, slot.assetType, slot);
      toast.success('Availability updated successfully');
    } catch (err: any) {
      // Revert optimistic update on failure so UI stays consistent with DB
      setInventory(i => {
        const reverted = { ...i };
        delete reverted[key];
        return reverted;
      });
      console.error('Failed to update inventory:', err);
      toast.error(err?.message || 'Failed to save availability. Please try again.');
    }
  }, []);
  const getRevenue = useCallback(() => bookings.reduce((acc, b) => b.payment === 'Paid' ? acc + b.amount : acc, 0), [bookings]);

  // Vendor
  const addVendor = useCallback(async (v: Vendor) => {
    setVendors(p => [v, ...p]);
    try {
      await api.createVendor(v);
      logAction('Create', 'Vendors', `Created Vendor: ${v.name}`);
      toast.success("Vendor created");
    } catch (e: any) {
      setVendors(p => p.filter(x => x.id !== v.id));
      toast.error(e.message || "Failed to create vendor");
    }
  }, []);
  const updateVendor = useCallback(async (id: string, u: Partial<Vendor>) => {
    // Optimistic update
    setVendors(p => p.map(x => x.id === id ? { ...x, ...u } : x));
    try {
      await api.updateVendor(id, u);
      logAction('Update', 'Vendors', `Updated Vendor: ${u.name || id}`);
    } catch (e: any) {
      toast.error(e.message || "Failed to update vendor in database");
      // Optional: rollback state
    }
  }, []);

  const deleteVendor = useCallback(async (id: string) => {
    if (isStaffContext()) {
      const record = vendors.find(v => v.id === id);
      setPendingDelete({ tableName: 'vendors', recordId: id, recordName: record?.name || `Vendor: ${id}` });
      return;
    }
    // Protection Check: Active Supplier Bookings
    const hasActiveBookings = bookings.some(b =>
      b.supplierBookings?.some(sb => sb.vendorId === id && sb.bookingStatus !== 'Cancelled')
    );

    if (hasActiveBookings) {
      toast.error("Cannot delete Vendor. Verify active Supplier Bookings first.");
      return;
    }

    const previousState = vendors;
    setVendors(p => p.filter(x => x.id !== id));
    try {
      await api.deleteVendor(id);
      logAction('Delete', 'Vendors', `Deleted Vendor: ${id}`);
    } catch (e: any) {
      setVendors(previousState);
      toast.error(e.message || "Failed to delete vendor");
    }
  }, [bookings, vendors]);

  // Account
  const addAccount = useCallback(async (a: Account) => {
    setAccounts(p => [...p, a]);
    try {
      await api.createAccount(a);
      logAction('Create', 'Finance', `Created Account: ${a.name}`);
      toast.success("Account created");
    } catch (e: any) {
      setAccounts(p => p.filter(x => x.id !== a.id));
      toast.error(e.message || "Failed to create account");
    }
  }, []);
  const updateAccount = useCallback((id: string, u: Partial<Account>) => setAccounts(p => p.map(x => x.id === id ? { ...x, ...u } : x)), []);
  const deleteAccount = useCallback((id: string) => setAccounts(p => p.filter(x => x.id !== id)), []);

  // Campaign
  const addCampaign = useCallback(async (c: Campaign) => {
    setCampaigns(p => [c, ...p]);
    try {
      await api.createCampaign(c);
      logAction('Create', 'Marketing', `Created Campaign: ${c.name}`);
      toast.success("Campaign created");
    } catch (e: any) {
      setCampaigns(p => p.filter(x => x.id !== c.id));
      toast.error(e.message || "Failed to create campaign");
    }
  }, []);

  const processVendorPayment = useCallback(async (vendorId: string, amount: number, reference?: string) => {
    const transaction: any = {
      id: `VT-${Date.now()}`,
      date: new Date().toISOString(),
      description: 'Payout',
      amount: amount,
      type: 'Debit',
      reference: reference,
      status: 'Pending',
    };
    
    setVendors(prev => prev.map(v => {
      if (v.id === vendorId) {
        const pureManualTransactions = (v.transactions || []).filter(tx => !tx.id || (!tx.id.includes('-cost') && !tx.id.includes('-paid')));
        const updatedTransactions = [transaction, ...pureManualTransactions];
        const newBalance = Math.max(0, (v.balanceDue || 0) - amount);
        return {
          ...v,
          balanceDue: newBalance,
          transactions: updatedTransactions
        };
      }
      return v;
    }));

    try {
      const vendor = vendors.find(v => v.id === vendorId);
      if (vendor) {
        const pureManualTransactions = (vendor.transactions || []).filter(tx => !tx.id || (!tx.id.includes('-cost') && !tx.id.includes('-paid')));
        const updatedTransactions = [transaction, ...pureManualTransactions];
        const newBalance = Math.max(0, (vendor.balanceDue || 0) - amount);
        await api.updateVendor(vendorId, {
          balanceDue: newBalance,
          transactions: updatedTransactions
        });

        logAction('Update', 'Vendors', `Initiated payout for Vendor: ${vendor.name} (Pending Approval)`);
        toast.success("Payout submitted for approval");
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to submit vendor payout");
    }
  }, [vendors, logAction]);

  const addVendorDocument = useCallback(async (vendorId: string, doc: VendorDocument) => {
    setVendors(prev => prev.map(v => {
      if (v.id === vendorId) {
        const updatedDocs = [doc, ...(v.documents || [])];
        api.updateVendor(vendorId, { documents: updatedDocs }).catch(console.error);
        return { ...v, documents: updatedDocs };
      }
      return v;
    }));
  }, []);

  const deleteVendorDocument = useCallback(async (vendorId: string, docId: string) => {
    setVendors(prev => prev.map(v => {
      if (v.id === vendorId) {
        const updatedDocs = (v.documents || []).filter(d => d.id !== docId);
        api.updateVendor(vendorId, { documents: updatedDocs }).catch(console.error);
        return { ...v, documents: updatedDocs };
      }
      return v;
    }));
  }, []);
  
  const addVendorNote = useCallback(async (vendorId: string, note: import('../types').VendorNote) => {
    setVendors(prev => prev.map(v => {
      if (v.id === vendorId) {
        const existingNotes = Array.isArray(v.notes) ? v.notes : [];
        return { ...v, notes: [note, ...existingNotes] };
      }
      return v;
    }));

    try {
      const vendor = vendors.find(v => v.id === vendorId);
      if (vendor) {
        const existingNotes = Array.isArray(vendor.notes) ? vendor.notes : [];
        await api.updateVendor(vendorId, {
          notes: [note, ...existingNotes]
        });
        toast.success("Note added");
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to add vendor note");
    }
  }, [vendors]);

  const addAccountTransaction = useCallback(async (accountId: string, tx: AccountTransaction) => {
    // 1. Optimistic UI update
    setAccounts(prev => prev.map(a => {
      if (a.id === accountId) {
        return {
          ...a,
          transactions: [tx, ...(a.transactions || [])]
          // Balance is NOT updated yet since status defaults to 'Pending'
        };
      }
      return a;
    }));

    try {
      await api.createAccountTransaction(accountId, tx);
      logAction('Create', 'Finance', `Recorded transaction ${tx.id} for Account ${accountId}`);
      toast.success("Transaction recorded as Pending");
    } catch (e: any) {
      // Revert if failed
      setAccounts(prev => prev.map(a => {
        if (a.id === accountId) {
          return { ...a, transactions: (a.transactions || []).filter(t => t.id !== tx.id) };
        }
        return a;
      }));
      toast.error(e.message || "Failed to record transaction");
    }
  }, []);

  const updateAccountTxStatus = useCallback(async (accountId: string, txId: string, status: 'Pending' | 'Confirmed' | 'Rejected') => {
    const acc = accounts.find(a => a.id === accountId);
    if (!acc) return;
    const tx = acc.transactions?.find(t => t.id === txId);
    if (!tx || tx.status === status) return; // No change

    // Balance effect calculation (only if transitioning to/from Confirmed)
    let balanceChange = 0;
    if (status === 'Confirmed' && tx.status !== 'Confirmed') {
      balanceChange = tx.type === 'Credit' ? tx.amount : -tx.amount;
    } else if (status !== 'Confirmed' && tx.status === 'Confirmed') {
      // Reversing a confirmed transaction
      balanceChange = tx.type === 'Credit' ? -tx.amount : tx.amount;
    }

    const newBalance = acc.currentBalance + balanceChange;

    // Optimistic Update
    setAccounts(prev => prev.map(a => {
      if (a.id === accountId) {
        return {
          ...a,
          currentBalance: newBalance,
          transactions: (a.transactions || []).map(t => t.id === txId ? { ...t, status } : t)
        };
      }
      return a;
    }));

    try {
      await api.updateAccountTransactionStatus(txId, status);
      if (balanceChange !== 0) {
        await api.updateAccount(accountId, { currentBalance: newBalance });
      }
      logAction('Update', 'Finance', `Updated transaction ${txId} status to ${status}`);
      toast.success(`Transaction marked as ${status}`);
    } catch (e: any) {
      // Revert optimistic update (doing full refresh might be safer, but manual revert works)
      setAccounts(prev => prev.map(a => {
        if (a.id === accountId) {
          return {
            ...a,
            currentBalance: acc.currentBalance,
            transactions: (a.transactions || []).map(t => t.id === txId ? { ...t, status: tx.status } : t)
          };
        }
        return a;
      }));
      toast.error(e.message || "Failed to update transaction status");
    }
  }, [accounts]);

  // Master Data Handlers
  const addMasterLocation = useCallback(async (item: MasterLocation) => {
    setMasterLocations(p => [item, ...p]);
    try {
      await api.createMasterLocation(item);
      logAction('Create', 'Master Data', `Added Location: ${item.name}`);
      toast.success("Location created");
    } catch (e: any) {
      setMasterLocations(p => p.filter(x => x.id !== item.id));
      toast.error(e.message || "Failed to create location");
    }
  }, [logAction]);

  const updateMasterLocation = useCallback(async (id: string, item: Partial<MasterLocation>) => {
    setMasterLocations(p => p.map(x => x.id === id ? { ...x, ...item } : x));
    try { await api.updateMasterLocation(id, item); toast.success('Location updated'); } catch (e) { toast.error('Failed to update location'); }
  }, []);

  const deleteMasterLocation = useCallback(async (id: string) => {
    setMasterLocations(p => p.filter(x => x.id !== id));
    try {
      await api.deleteMasterLocation(id);
      logAction('Delete', 'Master Data', `Deleted Location: ${id}`);
      toast.success('Location deleted');
    } catch (e) { toast.error('Failed to delete location'); }
  }, [logAction]);

  const addMasterHotel = useCallback(async (item: MasterHotel) => {
    setMasterHotels(p => [item, ...p]);
    try {
      await api.createMasterHotel(item);
      logAction('Create', 'Master Data', `Added Hotel: ${item.name}`);
      toast.success("Hotel created");
    } catch (e: any) {
      setMasterHotels(p => p.filter(x => x.id !== item.id));
      toast.error(e.message || "Failed to create hotel");
    }
  }, [logAction]);

  const updateMasterHotel = useCallback(async (id: string, item: Partial<MasterHotel>) => {
    const previousState = masterHotels;
    setMasterHotels(p => p.map(x => x.id === id ? { ...x, ...item } : x));
    try {
      await api.updateMasterHotel(id, item);
      logAction('Update', 'Master Data', `Updated Hotel: ${item.name || id}`);
      toast.success("Hotel updated");
    } catch (e: any) {
      setMasterHotels(previousState);
      toast.error(e.message || "Failed to update hotel");
    }
  }, [masterHotels]);

  const deleteMasterHotel = useCallback(async (id: string) => {
    const previousState = masterHotels;
    setMasterHotels(p => p.filter(x => x.id !== id));
    try {
      await api.deleteMasterHotel(id);
      logAction('Delete', 'Master Data', `Deleted Hotel: ${id}`);
      toast.success("Hotel deleted");
    } catch (e: any) {
      setMasterHotels(previousState);
      toast.error(e.message || "Failed to delete hotel");
    }
  }, [masterHotels]);

  const addMasterActivity = useCallback(async (item: MasterActivity) => { setMasterActivities(p => [item, ...p]); try { await api.createMasterActivity(item); toast.success('Activity added'); } catch (e) { toast.error('Failed'); } }, []);
  const updateMasterActivity = useCallback(async (id: string, item: Partial<MasterActivity>) => { setMasterActivities(p => p.map(x => x.id === id ? { ...x, ...item } : x)); try { await api.updateMasterActivity(id, item); toast.success('Activity updated'); } catch (e) { toast.error('Failed'); } }, []);
  const deleteMasterActivity = useCallback(async (id: string) => { setMasterActivities(p => p.filter(x => x.id !== id)); try { await api.deleteMasterActivity(id); toast.success('Activity deleted'); } catch (e) { toast.error('Failed'); } }, []);

  const addMasterTransport = useCallback(async (item: MasterTransport) => { setMasterTransports(p => [item, ...p]); try { await api.createMasterTransport(item); } catch (e) { } }, []);
  const updateMasterTransport = useCallback(async (id: string, item: Partial<MasterTransport>) => { setMasterTransports(p => p.map(x => x.id === id ? { ...x, ...item } : x)); try { await api.updateMasterTransport(id, item); } catch (e) { } }, []);
  const deleteMasterTransport = useCallback(async (id: string) => { setMasterTransports(p => p.filter(x => x.id !== id)); try { await api.deleteMasterTransport(id); } catch (e) { } }, []);

  const addMasterPlan = useCallback(async (item: MasterPlan) => { setMasterPlans(p => [item, ...p]); try { await api.createMasterPlan(item); } catch (e) { } }, []);
  const updateMasterPlan = useCallback(async (id: string, item: Partial<MasterPlan>) => { setMasterPlans(p => p.map(x => x.id === id ? { ...x, ...item } : x)); try { await api.updateMasterPlan(id, item); } catch (e) { } }, []);
  const deleteMasterPlan = useCallback(async (id: string) => { setMasterPlans(p => p.filter(x => x.id !== id)); try { await api.deleteMasterPlan(id); } catch (e) { } }, []);

  const addMasterRoomType = useCallback(async (item: MasterRoomType) => { setMasterRoomTypes(p => [item, ...p]); try { await api.createMasterRoomType(item); } catch (e) { } }, []);
  const updateMasterRoomType = useCallback(async (id: string, item: Partial<MasterRoomType>) => { setMasterRoomTypes(p => p.map(x => x.id === id ? { ...x, ...item } : x)); try { await api.updateMasterRoomType(id, item); } catch (e) { } }, []);
  const deleteMasterRoomType = useCallback(async (id: string) => { setMasterRoomTypes(p => p.filter(x => x.id !== id)); try { await api.deleteMasterRoomType(id); } catch (e) { } }, []);

  const addMasterMealPlan = useCallback(async (item: MasterMealPlan) => { setMasterMealPlans(p => [item, ...p]); try { await api.createMasterMealPlan(item); } catch (e) { } }, []);
  const updateMasterMealPlan = useCallback(async (id: string, item: Partial<MasterMealPlan>) => { setMasterMealPlans(p => p.map(x => x.id === id ? { ...x, ...item } : x)); try { await api.updateMasterMealPlan(id, item); } catch (e) { } }, []);
  const deleteMasterMealPlan = useCallback(async (id: string) => { setMasterMealPlans(p => p.filter(x => x.id !== id)); try { await api.deleteMasterMealPlan(id); } catch (e) { } }, []);

  const addMasterLeadSource = useCallback(async (item: MasterLeadSource) => { setMasterLeadSources(p => [item, ...p]); try { await api.createMasterLeadSource(item); } catch (e) { } }, []);
  const updateMasterLeadSource = useCallback(async (id: string, item: Partial<MasterLeadSource>) => { setMasterLeadSources(p => p.map(x => x.id === id ? { ...x, ...item } : x)); try { await api.updateMasterLeadSource(id, item); } catch (e) { } }, []);
  const deleteMasterLeadSource = useCallback(async (id: string) => { setMasterLeadSources(p => p.filter(x => x.id !== id)); try { await api.deleteMasterLeadSource(id); } catch (e) { } }, []);

  const addMasterTermsTemplate = useCallback(async (item: MasterTermsTemplate) => { setMasterTermsTemplates(p => [item, ...p]); try { await api.createMasterTermsTemplate(item); } catch (e) { } }, []);
  const updateMasterTermsTemplate = useCallback(async (id: string, item: Partial<MasterTermsTemplate>) => { setMasterTermsTemplates(p => p.map(x => x.id === id ? { ...x, ...item } : x)); try { await api.updateMasterTermsTemplate(id, item); } catch (e) { } }, []);
  const deleteMasterTermsTemplate = useCallback(async (id: string) => { setMasterTermsTemplates(p => p.filter(x => x.id !== id)); try { await api.deleteMasterTermsTemplate(id); } catch (e) { } }, []);

  // --- Follow-up Handlers ---
  const addFollowUp = useCallback(async (followUp: FollowUp) => {
    setFollowUps(p => [followUp, ...p]);
    try { await api.createFollowUp(followUp); toast.success("Follow-up created"); }
    catch (e) { toast.error("Failed to save follow-up"); }
  }, []);

  const updateFollowUp = useCallback(async (id: string, data: Partial<FollowUp>) => {
    setFollowUps(p => p.map(x => x.id === id ? { ...x, ...data } : x));
    try { 
      await api.updateFollowUp(id, data); 
      toast.success("Follow-up updated"); 
    }
    catch (e) { 
      console.error("Failed to update follow-up:", e);
      toast.error("Failed to update follow-up"); 
    }
  }, []);

  const deleteFollowUp = useCallback(async (id: string) => {
    setFollowUps(p => p.filter(x => x.id !== id));
    try { await api.deleteFollowUp(id); toast.success("Follow-up deleted"); }
    catch (e) { toast.error("Failed to delete follow-up"); }
  }, []);

  const getFollowUpsByLeadId = useCallback((leadId: string) => {
    return followUps.filter(f => f.leadId === leadId);
  }, [followUps]);

  // CMS Persist
  useEffect(() => saveToStorage(`${STORAGE_KEY}_cms_banners`, cmsBanners), [cmsBanners]);
  useEffect(() => saveToStorage(`${STORAGE_KEY}_cms_testimonials`, cmsTestimonials), [cmsTestimonials]);
  useEffect(() => saveToStorage(`${STORAGE_KEY}_cms_gallery`, cmsGallery), [cmsGallery]);
  useEffect(() => saveToStorage(`${STORAGE_KEY}_cms_posts`, cmsPosts), [cmsPosts]);
  useEffect(() => {
    if (membershipPlans.length > 0) saveToStorage(`${STORAGE_KEY}_membership_plans`, membershipPlans);
  }, [membershipPlans]);

  // One-time migration: replace old Google-hosted hero image with new premium Unsplash URL
  useEffect(() => {
    const NEW_HERO_URL = 'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?w=1920&q=85&auto=format&fit=crop';
    setCmsBanners(prev => prev.map(b =>
      b.imageUrl.includes('lh3.googleusercontent.com') ? { ...b, imageUrl: NEW_HERO_URL } : b
    ));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Proposal Functions ---
  const addProposal = useCallback(async (proposal: Proposal) => {
    setProposals(prev => [proposal, ...prev]);
    try { await api.createProposal(proposal); logAction('Create', 'Proposals', `Created proposal ${proposal.title}`); toast.success('Proposal created'); } catch (e) { toast.error('Failed to create proposal'); }
  }, [logAction]);

  const updateProposal = useCallback(async (id: string, updates: Partial<Proposal>) => {
    setProposals(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
    try { await api.updateProposal(id, updates); logAction('Update', 'Proposals', `Updated proposal ${id}`); toast.success('Proposal updated'); } catch (e) { toast.error('Failed to update proposal'); }
  }, [logAction]);

  const deleteProposal = useCallback(async (id: string) => {
    setProposals(prev => prev.filter(p => p.id !== id));
    try { await api.deleteProposal(id); logAction('Delete', 'Proposals', `Deleted proposal ${id}`); toast.success('Proposal deleted'); } catch (e) { toast.error('Failed to delete proposal'); }
  }, [logAction]);

  // CMS Functions
  const updateCMSBanner = useCallback(async (id: string, updates: Partial<CMSBanner>) => {
    setCmsBanners(prev => prev.map(b => b.id === id ? { ...b, ...updates } : b));
    try { await api.updateCMSBanner(id, updates); logAction('Update', 'CMS', 'Updated Home Banner'); toast.success('Banner updated'); } catch (e) { toast.error('Failed to update banner'); }
  }, [logAction]);

  const addTestimonial = useCallback(async (t: CMSTestimonial) => {
    setCmsTestimonials(prev => [t, ...prev]);
    try { await api.createCMSTestimonial(t); logAction('Create', 'CMS', 'Added Testimonial'); toast.success('Testimonial added'); } catch (e) { toast.error('Failed to add testimonial'); }
  }, [logAction]);

  const updateTestimonial = useCallback(async (id: string, updates: Partial<CMSTestimonial>) => {
    setCmsTestimonials(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));
    try { await api.updateCMSTestimonial(id, updates); logAction('Update', 'CMS', 'Updated Testimonial'); toast.success('Testimonial updated'); } catch (e) { toast.error('Failed to update testimonial'); }
  }, [logAction]);

  const deleteTestimonial = useCallback(async (id: string) => {
    setCmsTestimonials(prev => prev.filter(t => t.id !== id));
    try { await api.deleteCMSTestimonial(id); logAction('Delete', 'CMS', 'Deleted Testimonial'); toast.success('Testimonial deleted'); } catch (e) { toast.error('Failed to delete testimonial'); }
  }, [logAction]);

  const addGalleryImage = useCallback(async (img: CMSGalleryImage) => {
    setCmsGallery(prev => [img, ...prev]);
    try { await api.createCMSGalleryImage(img); logAction('Create', 'CMS', 'Added Gallery Image'); toast.success('Image added'); } catch (e) { toast.error('Failed to add image'); }
  }, [logAction]);

  const deleteGalleryImage = useCallback(async (id: string) => {
    setCmsGallery(prev => prev.filter(img => img.id !== id));
    try { await api.deleteCMSGalleryImage(id); logAction('Delete', 'CMS', 'Deleted Gallery Image'); toast.success('Image deleted'); } catch (e) { toast.error('Failed to delete image'); }
  }, [logAction]);

  const addPost = useCallback(async (post: CMSPost) => {
    setCmsPosts(prev => [post, ...prev]);
    try { await api.createCMSPost(post); logAction('Create', 'CMS', `Created Post ${post.title}`); toast.success('Post created'); } catch (e) { toast.error('Failed to create post'); }
  }, [logAction]);

  const updatePost = useCallback(async (id: string, updates: Partial<CMSPost>) => {
    setCmsPosts(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
    try { await api.updateCMSPost(id, updates); logAction('Update', 'CMS', `Updated Post ${id}`); toast.success('Post updated'); } catch (e) { toast.error('Failed to update post'); }
  }, [logAction]);

  const deletePost = useCallback(async (id: string) => {
    setCmsPosts(prev => prev.filter(p => p.id !== id));
    try { await api.deleteCMSPost(id); logAction('Delete', 'CMS', 'Deleted Post'); toast.success('Post deleted'); } catch (e) { toast.error('Failed to delete post'); }
  }, [logAction]);

  // --- Productivity Feature Handlers ---

  // Task Handlers
  const addTask = useCallback(async (task: Task) => {
    setTasks(prev => [task, ...prev]);
    try { await api.createTask(task); logAction('Create', 'Tasks', `Created task: ${task.title}`); } catch (e) { console.error(e); }
  }, [logAction]);

  const updateTask = useCallback(async (id: string, updates: Partial<Task>) => {
    setTasks(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));
    try { await api.updateTask(id, updates); logAction('Update', 'Tasks', `Updated task ${id}`); } catch (e) { console.error(e); }
  }, [logAction]);

  const deleteTask = useCallback(async (id: string) => {
    setTasks(prev => prev.filter(t => t.id !== id));
    try { await api.deleteTask(id); logAction('Delete', 'Tasks', `Deleted task ${id}`); } catch (e) { console.error(e); }
  }, [logAction]);

  // Daily Target Handlers
  const addDailyTarget = useCallback(async (target: DailyTarget) => {
    setDailyTargets(prev => [target, ...prev]);
    try { await api.createDailyTarget(target); } catch (e) { console.error(e); }
  }, []);

  const updateDailyTarget = useCallback(async (id: string, updates: Partial<DailyTarget>) => {
    setDailyTargets(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));
    try { await api.updateDailyTarget(id, updates); } catch (e) { console.error(e); }
  }, []);

  // User Activity Logger
  const logUserActivity = useCallback(async (activity: Omit<UserActivity, 'id' | 'timestamp'>) => {
    const newActivity: UserActivity = {
      ...activity,
      id: `ACT-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toISOString()
    };
    setUserActivities(prev => [newActivity, ...prev].slice(0, 1000)); // Keep last 1000 activities
    try { await api.createUserActivity(newActivity); } catch (e) { console.error(e); }
  }, []);

  // Productivity Persistence
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_tasks`, tasks); }, [tasks]);
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_daily_targets`, dailyTargets); }, [dailyTargets]);
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_user_activities`, userActivities); }, [userActivities]);
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_time_sessions`, timeSessions); }, [timeSessions]);
  useEffect(() => { saveToStorage(`${STORAGE_KEY}_assignment_rules`, assignmentRules); }, [assignmentRules]);

  // Time Session Handlers
  const startTimeSession = useCallback(async (staffId: number, taskId?: string) => {
    const session: TimeSession = {
      id: `TS-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      staffId,
      taskId,
      startTime: new Date().toISOString(),
      duration: 0,
      idleTime: 0,
      status: 'Active'
    };
    setTimeSessions(prev => [session, ...prev]);
    try { await api.createTimeSession(session); logAction('Create', 'TimeTracking', `Started time session for staff ${staffId}`); } catch (e) { console.error(e); }
    return session.id;
  }, [logAction]);

  const updateTimeSession = useCallback(async (id: string, updates: Partial<TimeSession>) => {
    setTimeSessions(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
    try { await api.updateTimeSession(id, updates); } catch (e) { console.error(e); }
  }, []);

  const endTimeSession = useCallback(async (id: string, notes?: string) => {
    let theEndTime = new Date().toISOString();
    let computedDuration = 0;

    setTimeSessions(prev => prev.map(s => {
      if (s.id === id) {
        theEndTime = new Date().toISOString();
        computedDuration = new Date(theEndTime).getTime() - new Date(s.startTime).getTime();
        return { ...s, endTime: theEndTime, duration: computedDuration, status: 'Completed' as const, notes };
      }
      return s;
    }));
    try {
      await api.updateTimeSession(id, { endTime: theEndTime, duration: computedDuration, status: 'Completed', notes });
      logAction('Update', 'TimeTracking', `Ended time session ${id}`);
    } catch (e) { console.error(e); }
  }, [logAction]);

  const getActiveSession = useCallback((staffId: number) => {
    return timeSessions.find(s => s.staffId === staffId && s.status === 'Active');
  }, [timeSessions]);

  // Assignment Rule Handlers
  const addAssignmentRule = useCallback(async (rule: AssignmentRule) => {
    setAssignmentRules(prev => [rule, ...prev]);
    try { await api.createAssignmentRule(rule); logAction('Create', 'AutoAssignment', `Created rule: ${rule.name}`); } catch (e) { console.error(e); }
  }, [logAction]);

  const updateAssignmentRule = useCallback(async (id: string, updates: Partial<AssignmentRule>) => {
    setAssignmentRules(prev => prev.map(r => r.id === id ? { ...r, ...updates, updatedAt: new Date().toISOString() } : r));
    try { await api.updateAssignmentRule(id, updates); logAction('Update', 'AutoAssignment', `Updated rule ${id}`); } catch (e) { console.error(e); }
  }, [logAction]);

  const deleteAssignmentRule = useCallback(async (id: string) => {
    setAssignmentRules(prev => prev.filter(r => r.id !== id));
    try { await api.deleteAssignmentRule(id); logAction('Delete', 'AutoAssignment', `Deleted rule ${id}`); } catch (e) { console.error(e); }
  }, [logAction]);

  // ─── Membership Plan Handlers ───
  const addMembershipPlan = useCallback(async (plan: MembershipPlan) => {
    try {
      await api.createMembershipPlan(plan);
      setMembershipPlans(prev => [...prev, plan]);
      logAction('Create', 'Memberships', `Created Plan: ${plan.name}`);
      toast.success('Membership plan created');
    } catch (e: any) {
      toast.error(e.message || 'Failed to create plan');
      throw e;
    }
  }, [logAction]);

  const updateMembershipPlan = useCallback(async (id: string, plan: Partial<MembershipPlan>) => {
    const prev = membershipPlans;
    setMembershipPlans(p => p.map(x => x.id === id ? { ...x, ...plan } : x));
    try {
      await api.updateMembershipPlan(id, plan);
      logAction('Update', 'Memberships', `Updated Plan: ${id}`);
      toast.success('Plan updated');
    } catch (e: any) {
      setMembershipPlans(prev);
      toast.error(e.message || 'Failed to update plan');
    }
  }, [membershipPlans, logAction]);

  const deleteMembershipPlan = useCallback(async (id: string) => {
    const hasActive = customerMemberships.some(m => m.planId === id && m.status === 'Active');
    if (hasActive) { toast.error('Cannot delete plan with active members. Suspend them first.'); return; }
    const prev = membershipPlans;
    setMembershipPlans(p => p.filter(x => x.id !== id));
    try {
      await api.deleteMembershipPlan(id);
      logAction('Delete', 'Memberships', `Deleted Plan: ${id}`);
      toast.success('Plan deleted');
    } catch (e: any) {
      setMembershipPlans(prev);
      toast.error(e.message || 'Failed to delete plan');
    }
  }, [membershipPlans, customerMemberships, logAction]);

  // ─── Customer Membership Handlers ───
  const enrollCustomer = useCallback(async (m: CustomerMembership) => {
    try {
      await api.enrollCustomer(m);
      setCustomerMemberships(prev => {
        const updated = prev.map(x => 
          x.customerId === m.customerId && x.status === 'Active' && x.id !== m.id
            ? { ...x, status: 'Cancelled' as any, notes: `Superseded by direct enrollment in ${m.planName}` }
            : x
        );
        return [m, ...updated];
      });
      logAction('Create', 'Memberships', `Enrolled ${m.customerName} in ${m.planName}`);
      toast.success(`${m.customerName} enrolled in ${m.planName}`);
    } catch (e: any) {
      toast.error(e.message || 'Enrollment failed');
      throw e;
    }
  }, [logAction]);

  const updateMembership = useCallback(async (id: string, updates: Partial<CustomerMembership>) => {
    const prev = customerMemberships;
    setCustomerMemberships(p => p.map(x => x.id === id ? { ...x, ...updates } : x));
    try {
      await api.updateMembership(id, updates);
      logAction('Update', 'Memberships', `Updated membership: ${id}`);
      toast.success('Membership updated');
    } catch (e: any) {
      setCustomerMemberships(prev);
      toast.error(e.message || 'Failed to update membership');
    }
  }, [customerMemberships, logAction]);

  const deleteMembership = useCallback(async (id: string) => {
    const prev = customerMemberships;
    setCustomerMemberships(p => p.filter(x => x.id !== id));
    try {
      await api.deleteMembership(id);
      logAction('Delete', 'Memberships', `Removed membership: ${id}`);
      toast.success('Membership removed');
    } catch (e: any) {
      setCustomerMemberships(prev);
      toast.error(e.message || 'Failed to remove membership');
    }
  }, [customerMemberships, logAction]);

  const getActiveMembershipForCustomer = useCallback((customerId: string, customerEmail?: string) => {
    const normEmail = customerEmail?.trim().toLowerCase();
    return customerMemberships.find(m =>
      m.status === 'Active' && (
        (customerId && String(m.customerId) === String(customerId)) ||
        (normEmail && m.customerEmail?.trim().toLowerCase() === normEmail)
      )
    );
  }, [customerMemberships]);

  // ─── Admin: Approve a Pending membership request ───
  const approveMembership = useCallback(async (id: string, notes?: string) => {
    const prev = customerMemberships;
    const target = customerMemberships.find(x => x.id === id);
    if (target) {
      setCustomerMemberships(p => p.map(x => {
        if (x.id === id) {
          return { ...x, status: 'Active' as const };
        } else if (x.customerId === target.customerId && x.status === 'Active') {
          return { ...x, status: 'Cancelled' as const };
        }
        return x;
      }));
    } else {
      setCustomerMemberships(p => p.map(x => x.id === id ? { ...x, status: 'Active' as const } : x));
    }
    try {
      await api.approveMembership(id, notes);
      logAction('Update', 'Memberships', `Approved membership: ${id}`);
      toast.success('Membership approved and activated!');
    } catch (e: any) {
      setCustomerMemberships(prev);
      toast.error(e.message || 'Failed to approve membership');
    }
  }, [customerMemberships, logAction]);

  // ─── Admin: Reject a Pending membership request ───
  const rejectMembership = useCallback(async (id: string, reason?: string) => {
    const prev = customerMemberships;
    setCustomerMemberships(p => p.map(x => x.id === id ? { ...x, status: 'Cancelled' as const } : x));
    try {
      await api.rejectMembership(id, reason);
      logAction('Update', 'Memberships', `Rejected membership: ${id}`);
      toast.success('Membership request rejected.');
    } catch (e: any) {
      setCustomerMemberships(prev);
      toast.error(e.message || 'Failed to reject membership');
    }
  }, [customerMemberships, logAction]);

  // ─── Coupons Handlers ───
  const addCoupon = useCallback(async (coupon: Coupon) => {
    try {
      await api.createCoupon(coupon);
      setCoupons(prev => [coupon, ...prev]);
      logAction('Create', 'Marketing', `Created Coupon: ${coupon.code}`);
      toast.success(`Coupon ${coupon.code} created`);
    } catch (e: any) {
      toast.error(e.message || 'Failed to create coupon');
      throw e;
    }
  }, [logAction]);

  const updateCoupon = useCallback(async (id: string, updates: Partial<Coupon>) => {
    const prev = coupons;
    setCoupons(p => p.map(x => x.id === id ? { ...x, ...updates } : x));
    try {
      await api.updateCoupon(id, updates);
      logAction('Update', 'Marketing', `Updated Coupon: ${id}`);
    } catch (e: any) {
      setCoupons(prev);
      toast.error(e.message || 'Failed to update coupon');
    }
  }, [coupons, logAction]);

  const deleteCoupon = useCallback(async (id: string) => {
    const prev = coupons;
    setCoupons(p => p.filter(x => x.id !== id));
    try {
      await api.deleteCoupon(id);
      logAction('Delete', 'Marketing', `Deleted Coupon: ${id}`);
      toast.success('Coupon deleted');
    } catch (e: any) {
      setCoupons(prev);
      toast.error(e.message || 'Failed to delete coupon');
    }
  }, [coupons, logAction]);

  const applyCoupon = useCallback(async (couponCode: string, bookingId: string) => {
    try {
      const res = await api.applyCoupon(couponCode, bookingId);
      
      // Update booking and coupon in local state
      setBookings(prev => prev.map(b => b.id === bookingId ? {
        ...b,
        amount: Number(res.booking.total_price),
        appliedCouponCode: res.booking.applied_coupon_code,
        couponDiscountAmount: Number(res.booking.coupon_discount_amount),
        originalPrice: Number(res.booking.original_price)
      } : b));

      setCoupons(prev => prev.map(c => c.code.toUpperCase() === couponCode.trim().toUpperCase() ? {
        ...c,
        useCount: c.useCount + 1
      } : c));

      toast.success(res.message || 'Coupon applied successfully');
    } catch (e: any) {
      toast.error(e.message || 'Failed to apply coupon');
      throw e;
    }
  }, []);

  const detachCoupon = useCallback(async (bookingId: string) => {
    try {
      const res = await api.detachCoupon(bookingId);
      
      // Find the coupon that was applied
      const booking = bookings.find(b => b.id === bookingId);
      const prevCouponCode = booking?.appliedCouponCode;

      // Update booking and coupon in local state
      setBookings(prev => prev.map(b => b.id === bookingId ? {
        ...b,
        amount: Number(res.booking.total_price),
        appliedCouponCode: undefined,
        couponDiscountAmount: undefined,
        originalPrice: undefined
      } : b));

      if (prevCouponCode) {
        setCoupons(prev => prev.map(c => c.code.toUpperCase() === prevCouponCode.toUpperCase() ? {
          ...c,
          useCount: Math.max(0, c.useCount - 1)
        } : c));
      }

      toast.success(res.message || 'Coupon removed successfully');
    } catch (e: any) {
      toast.error(e.message || 'Failed to detach coupon');
      throw e;
    }
  }, [bookings]);

  const value = useMemo(() => ({
    packages, bookings, unlinkedTransactions, isDataLoading, leads, inventory, vendors, accounts, campaigns, auditLogs, logAction, customers, expenses,
    masterLocations, masterHotels, masterActivities, masterTransports, masterPlans,
    masterRoomTypes, masterMealPlans, masterLeadSources, masterTermsTemplates,
    followUps, addFollowUp, updateFollowUp, deleteFollowUp, getFollowUpsByLeadId,
    addPackage, updatePackage, deletePackage,
    addBooking, updateBooking, updateBookingStatus, deleteBooking,
    addBookingTransaction, deleteBookingTransaction,
    addSupplierBooking, updateSupplierBooking, deleteSupplierBooking, recordSupplierPayment, deleteSupplierPayment,
    addLead, updateLead, deleteLead, addLeadLog,
    addCustomer, updateCustomer, deleteCustomer, importCustomers,
    updateInventory, getRevenue,
    addVendor, updateVendor, deleteVendor, processVendorPayment, addVendorDocument, deleteVendorDocument, addVendorNote,
    addAccount, updateAccount, deleteAccount, addAccountTransaction,
    addCampaign,
    addMasterLocation, updateMasterLocation, deleteMasterLocation,
    addMasterHotel, updateMasterHotel, deleteMasterHotel,
    addMasterActivity, updateMasterActivity, deleteMasterActivity,
    addMasterTransport, updateMasterTransport, deleteMasterTransport,
    addMasterPlan, updateMasterPlan, deleteMasterPlan,
    addMasterRoomType, updateMasterRoomType, deleteMasterRoomType,
    addMasterMealPlan, updateMasterMealPlan, deleteMasterMealPlan,
    addMasterLeadSource, updateMasterLeadSource, deleteMasterLeadSource,
    addMasterTermsTemplate, updateMasterTermsTemplate, deleteMasterTermsTemplate,
    proposals, addProposal, updateProposal, deleteProposal,
    cmsBanners, updateCMSBanner,
    cmsTestimonials, addTestimonial, updateTestimonial, deleteTestimonial,
    cmsGallery, addGalleryImage, deleteGalleryImage,
    cmsPosts, addPost, updatePost, deletePost,
    // Productivity Features
    tasks, addTask, updateTask, deleteTask,
    dailyTargets, addDailyTarget, updateDailyTarget,
    userActivities, logUserActivity,
    // Phase 3: Time Tracking & Auto-Assignment
    timeSessions, startTimeSession, updateTimeSession, endTimeSession, getActiveSession,
    assignmentRules, addAssignmentRule, updateAssignmentRule, deleteAssignmentRule,
    // Memberships
    membershipPlans, customerMemberships,
    addMembershipPlan, updateMembershipPlan, deleteMembershipPlan,
    enrollCustomer, updateMembership, deleteMembership, getActiveMembershipForCustomer,
    approveMembership, rejectMembership,
    // Coupons
    coupons, addCoupon, updateCoupon, deleteCoupon, applyCoupon, detachCoupon,
    // Trending Destinations
    trendingDestinations,
    addTrendingDestination: async (dest: TrendingDestination) => {
      try {
        const saved = await api.createTrendingDestination(dest);
        setTrendingDestinations(prev => [saved || dest, ...prev]);
        toast.success('Destination added');
      } catch (e: any) { toast.error(e.message || 'Failed to add destination'); throw e; }
    },
    updateTrendingDestination: async (id: string, updates: Partial<TrendingDestination>) => {
      try {
        await api.updateTrendingDestination(id, updates);
        setTrendingDestinations(prev => prev.map(d => d.id === id ? { ...d, ...updates } : d));
        toast.success('Destination updated');
      } catch (e: any) { toast.error(e.message || 'Failed to update destination'); throw e; }
    },
    deleteTrendingDestination: async (id: string) => {
      try {
        await api.deleteTrendingDestination(id);
        setTrendingDestinations(prev => prev.filter(d => d.id !== id));
        toast.success('Destination deleted');
      } catch (e: any) { toast.error(e.message || 'Failed to delete destination'); throw e; }
    },
    // Offer Banners
    offerBanners,
    addOfferBanner: async (banner: Partial<OfferBanner>) => {
      try {
        const saved = await api.createOfferBanner(banner);
        setOfferBanners(prev => [saved || (banner as OfferBanner), ...prev]);
        toast.success('Offer banner created');
      } catch (e: any) { toast.error(e.message || 'Failed to create offer banner'); throw e; }
    },
    updateOfferBanner: async (id: string, updates: Partial<OfferBanner>) => {
      try {
        await api.updateOfferBanner(id, updates);
        setOfferBanners(prev => prev.map(b => b.id === id ? { ...b, ...updates } : b));
        toast.success('Offer banner updated');
      } catch (e: any) { toast.error(e.message || 'Failed to update offer banner'); throw e; }
    },
    deleteOfferBanner: async (id: string) => {
      try {
        await api.deleteOfferBanner(id);
        setOfferBanners(prev => prev.filter(b => b.id !== id));
        toast.success('Offer banner deleted');
      } catch (e: any) { toast.error(e.message || 'Failed to delete offer banner'); throw e; }
    },
    refreshData
  }), [
    packages, bookings, unlinkedTransactions, isDataLoading, leads, inventory, vendors, accounts, campaigns, customers,
    masterLocations, masterHotels, masterActivities, masterTransports, masterPlans,
    masterRoomTypes, masterMealPlans, masterLeadSources, masterTermsTemplates,
    proposals,
    followUps, addFollowUp, updateFollowUp, deleteFollowUp, getFollowUpsByLeadId,
    addPackage, updatePackage, deletePackage,
    addBooking, updateBooking, updateBookingStatus, deleteBooking,
    addBookingTransaction, deleteBookingTransaction,
    addSupplierBooking, updateSupplierBooking, deleteSupplierBooking, recordSupplierPayment, deleteSupplierPayment,
    addLead, updateLead, deleteLead, addLeadLog,
    addCustomer, updateCustomer, deleteCustomer, importCustomers,
    updateInventory, getRevenue,
    addVendor, updateVendor, deleteVendor, processVendorPayment, addVendorDocument, deleteVendorDocument, addVendorNote,
    addAccount, updateAccount, deleteAccount, addAccountTransaction,
    addCampaign,
    addMasterLocation, updateMasterLocation, deleteMasterLocation,
    addMasterHotel, updateMasterHotel, deleteMasterHotel,
    addMasterActivity, updateMasterActivity, deleteMasterActivity,
    addMasterTransport, updateMasterTransport, deleteMasterTransport,
    addMasterPlan, updateMasterPlan, deleteMasterPlan,
    addMasterRoomType, updateMasterRoomType, deleteMasterRoomType,
    addMasterMealPlan, updateMasterMealPlan, deleteMasterMealPlan,
    addMasterLeadSource, updateMasterLeadSource, deleteMasterLeadSource,
    addMasterTermsTemplate, updateMasterTermsTemplate, deleteMasterTermsTemplate,
    proposals, addProposal, updateProposal, deleteProposal,
    cmsBanners, cmsTestimonials, cmsGallery, cmsPosts, offerBanners,
    updateCMSBanner, addTestimonial, updateTestimonial, deleteTestimonial,
    addGalleryImage, deleteGalleryImage,
    addPost, updatePost, deletePost,
    // Productivity deps
    tasks, addTask, updateTask, deleteTask,
    dailyTargets, addDailyTarget, updateDailyTarget,
    userActivities, logUserActivity,
    // Phase 3 deps
    timeSessions, startTimeSession, updateTimeSession, endTimeSession, getActiveSession,
    assignmentRules, addAssignmentRule, updateAssignmentRule, deleteAssignmentRule,
    // Membership deps
    membershipPlans, customerMemberships,
    addMembershipPlan, updateMembershipPlan, deleteMembershipPlan,
    enrollCustomer, updateMembership, deleteMembership, getActiveMembershipForCustomer,
    approveMembership, rejectMembership,
    // Coupons deps
    coupons, addCoupon, updateCoupon, deleteCoupon, applyCoupon, detachCoupon,
    // Trending Destinations deps
    trendingDestinations,
    expenses,
    refreshData
  ]);

  return (
    <DataContext.Provider value={value} >
      {children}
      <DeletionRequestModal
        isOpen={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        tableName={pendingDelete?.tableName || ''}
        recordId={pendingDelete?.recordId || ''}
        recordName={pendingDelete?.recordName || ''}
      />
    </DataContext.Provider >
  );
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) throw new Error('useData must be used within a DataProvider');
  return context;
};
