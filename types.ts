
export enum UserRole {
  ADMIN = 'ADMIN',
  CUSTOMER = 'CUSTOMER',
  AGENT = 'AGENT'
}

export enum BookingStatus {
  PENDING = 'Pending',
  CONFIRMED = 'Confirmed',
  CANCELLED = 'Cancelled',
  COMPLETED = 'Completed'
}

export type BookingType = 'Tour' | 'Hotel' | 'Car' | 'Bus' | 'Train' | 'Flight';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  avatarUrl?: string;
}

export interface Package {
  id: string;
  title: string;
  days: number;
  groupSize: string;
  location: string;
  description: string;
  price: number;
  originalPrice?: number;          // Pre-discount price for offer strikethrough display
  pricingMode?: 'per_person' | 'group'; // How price is applied: per person or total group price
  image: string;
  tag?: string;
  tagColor?: string;
  theme: string;
  overview: string;
  highlights: { icon: string; label: string }[];
  itinerary: { day: number; title: string; desc: string }[];
  gallery: string[];
  status?: 'Active' | 'Inactive';
  remainingSeats?: number;
  offerEndTime?: string;           // ISO String for countdown
  included?: string[];
  notIncluded?: string[];
  builderData?: any;               // Raw Itinerary Builder state for editing
  proposalStatus?: 'Draft' | 'Sent' | 'Viewed' | 'Approved' | 'Changes Requested';
  proposalViewedAt?: string | null;
  proposalRespondedAt?: string | null;
  proposalFeedback?: string | null;
  addons?: ItineraryAddonItem[]; // Per-package configurable add-ons
  itinerary_status?: string;
  client_name?: string | null;
  client_id?: string | null;
  validity_date?: string | null;
  terms_and_conditions?: string | null;
  partnerCommissionType?: CommissionType;
  partnerCommissionValue?: number;
  videos?: PackageVideo[];
}

export type CancellationTone = 'emerald' | 'ocean' | 'amber' | 'rose';

export interface ItineraryAddonItem {
  id: string;
  label: string;
  price: number;
  unit?: string;
  rateText?: string;
}

export interface PaymentScheduleStep {
  id: string;
  title: string;
  description: string;
}

export interface CancellationPolicyTier {
  id: string;
  windowLabel: string;
  feeLabel: string;
  subLabel: string;
  tone: CancellationTone;
}

export interface PackageVideo {
  id: string;
  platform: 'youtube' | 'instagram' | 'facebook';
  url: string;
  caption?: string;
}


export interface Booking {
  id: string; // Internal UUID from DB
  bookingNumber?: number; // DB AUTO_INCREMENT number → displayed as BK-0001
  invoiceNo?: string; // Custom Invoice Number (e.g. BU-2602-0001)
  type: BookingType;
  customerId?: string; // Link to Customer Profile
  customer: string; // Keep for display/historic

  email: string;
  phone?: string;
  title: string;
  date: string;
  endDate?: string;
  amount: number;
  guests?: string;
  status: BookingStatus;
  payment: 'Paid' | 'Unpaid' | 'Deposit' | 'Refunded';
  details?: string;
  packageId?: string;
  assignedTo?: number;
  assignedStaffIds?: number[];
  assignedToName?: string;
  assignedToInitials?: string;
  assignedToColor?: string;
  assignedToRole?: string;
  supplierBookings?: SupplierBooking[];
  transactions?: BookingTransaction[];
  notes?: BookingNote[];
  // Live Operations fields (synced with MySQL)
  durationDays?: number;       // Explicit trip duration — avoids fragile package lookup
  paxCount?: number;           // Explicit passenger count — avoids regex on guests string
  whatsappGroupUrl?: string;   // WhatsApp group link for the tour group
  liveStatus?: 'Live' | 'Completed' | 'Cancelled' | 'Issue'; // Operational status
  partnerId?: string;          // Link to Partner
  partnerName?: string;
  partnerCompanyName?: string;
  leadId?: string;             // Associated lead ID if converted
  
  // NEW: Lead CRM Carry Forward Fields
  whatsapp?: string;           // WhatsApp Number
  isWhatsappSame?: boolean;    // Is WhatsApp same as primary phone number
  altPhone?: string;           // Alternate Phone Number
  paxAdult?: number;           // Number of adults
  paxChild?: number;           // Number of children
  paxInfant?: number;          // Number of infants
  serviceType?: string;        // Category of service requested
  residentialAddress?: string; // Residential Address
  officeAddress?: string;      // Office Address
  appliedCouponCode?: string;
  couponDiscountAmount?: number;
  originalPrice?: number;
  checklist?: TourChecklistItem[]; // 10-Point Pre-Tour Checklist items
  tripFormToken?: string;
  tripFormStatus?: 'Not Sent' | 'Sent' | 'Submitted' | 'Reviewed';
  createdAt?: string;
}

export interface BookingNote {
  id: string;
  text: string;
  date: string;
  author: string;
  isPinned?: boolean;
}

export interface BookingTransaction {
  id: string;
  bookingId: string;
  date: string;
  amount: number;
  type: 'Payment' | 'Refund';
  method: 'Cash' | 'Bank Transfer' | 'UPI' | 'Credit Card' | 'Cheque';
  reference?: string;
  notes?: string;
  recordedBy?: string;
  status?: 'Pending' | 'Verified' | 'Rejected';
  receiptUrl?: string;
}

export type SupplierBookingStatus = 'Pending' | 'Confirmed' | 'Cancelled' | 'Partially Paid' | 'Paid';

export interface SupplierPayment {
  id: string;
  amount: number;
  paymentDate: string; // YYYY-MM-DD
  paymentMethod: 'Cash' | 'Bank Transfer' | 'UPI' | 'Credit Card' | 'Cheque' | 'Net Banking' | string;
  reference?: string;
  notes?: string;
  recordedBy?: string;
  receiptUrl?: string;
  createdAt?: string;
}

export interface SupplierBooking {
  id: string;
  bookingId: string;
  vendorId: string;
  serviceType: 'Hotel' | 'Transport' | 'Flight' | 'Activity' | 'Guide' | 'Other' | string;
  confirmationNumber?: string;
  cost: number;
  paidAmount: number;
  paymentStatus: 'Unpaid' | 'Partially Paid' | 'Paid' | 'Refunded';
  bookingStatus: SupplierBookingStatus;
  paymentDueDate?: string; // ISO String
  notes?: string;
  payments?: SupplierPayment[]; // Structured list of partial payment installments
  // Transport-specific fields (Live Operations)
  driverName?: string;    // Actual driver name
  driverPhone?: string;   // Driver contact number
  vehicleNumber?: string; // Vehicle registration number
}

export interface BookingDailyDeliverable {
  id: string;
  bookingId: string;
  dayNumber: number;
  itemName: string;
  itemType: 'meal' | 'transport' | 'guide' | 'activity' | 'hotel' | 'other';
  scheduledTime?: string;
  status: 'Pending' | 'Verified Success' | 'Delayed' | 'Substituted';
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

// ─── 10-Point Pre-Tour Booking Checklist ───────────────────────────────────
export type TourChecklistStatus = 'Not Updated' | 'In Progress' | 'Completed' | 'Not Applicable';

export type TourChecklistCategory = 'Visa' | 'Tickets' | 'Hotel' | 'Transport' | 'Activities' | 'Vouchers' | 'Briefing' | 'Other';

export interface TourChecklistItem {
  id: string;
  bookingId?: string;
  taskNumber: number; // 1 to 10 standard items
  title: string;
  category: TourChecklistCategory;
  status: TourChecklistStatus;
  assignedStaffId?: number;
  assignedStaffName?: string;
  notes?: string;
  dueDate?: string;
  completedAt?: string;
  updatedAt?: string;
}

// Attendance log entry persisted per-day per-staff in MySQL attendance_logs table
export type AttendanceStatus = 'Present' | 'Late' | 'Absent' | 'On Break' | 'On Field' | 'Remote' | 'On Leave' | 'Half Day' | 'Pending Regularization';

export interface AttendanceLog {
  id: string;
  staffId: number;
  date: string;           // YYYY-MM-DD
  status: AttendanceStatus;
  checkInTime?: string;   // ISO DateTime string
  checkOutTime?: string;  // ISO DateTime string
  breakStartTime?: string | null;
  totalBreakMinutes?: number;
  workedMinutes?: number;
  systemActiveMinutes?: number;
  isLate?: boolean;
  lateMinutes?: number;
  overtimeMinutes?: number;
  shiftName?: string;
  location?: string | null;
  ipAddress?: string | null;
  deviceInfo?: string | null;
  notes?: string | null;
  regularizationStatus?: 'None' | 'Requested' | 'Approved' | 'Rejected' | null;
  regularizationReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AttendanceBreak {
  id: string;
  attendanceId: string;
  staffId: number;
  breakType: string;
  startTime: string;
  endTime?: string | null;
  durationMinutes?: number;
  createdAt?: string;
}

export interface AttendanceSession {
  id: string;
  attendanceId: string;
  staffId: number;
  sessionNumber: number;
  sessionStart: string;
  sessionEnd?: string | null;
  lastPingTime: string;
  activeMinutes: number;
  idleMinutes: number;
  systemMinutes: number;
  loginType: 'web_login' | 'auto_resume' | 'tab_open';
  logoutType?: 'manual_logout' | 'session_timeout' | 'tab_close' | 'shift_end' | null;
  ipAddress?: string | null;
  deviceInfo?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffLeave {
  id: string;
  staffId: number;
  staffName?: string;
  department?: string;
  role?: string;
  initials?: string;
  color?: string;
  leaveType: 'Casual' | 'Sick' | 'Paid' | 'Unpaid' | 'Half Day';
  startDate: string;
  endDate: string;
  daysCount: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  gradeLevel?: string;
  assignedManagerId?: number | null;
  assignedManagerName?: string | null;
  assignedManagerEmail?: string | null;
  approvedBy?: number | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  rejectionReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AttendanceSettings {
  id?: string;
  shift_start?: string;
  shift_end?: string;
  grace_period_mins?: number;
  half_day_hours?: number;
  full_day_hours?: number;
  work_days?: string;
  auto_clockout_time?: string;
  auto_clockin_on_login?: number | boolean;
  idle_threshold_seconds?: number;
  auto_clockout_idle_minutes?: number;
  ip_restriction_enabled?: number | boolean;
  allowed_ips?: string | null;
  updated_at?: string;
}

export interface TodayRosterItem {
  id: string;
  staffId: number;
  name: string;
  email: string;
  role: string;
  userType: string;
  department: string;
  initials: string;
  color: string;
  lastActive?: string | null;
  status: AttendanceStatus;
  isLate: boolean;
  firstLoginTime?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  breakStartTime?: string | null;
  workedMinutes: number;
  activeMinutes: number;
  idleMinutes: number;
  systemMinutes: number;
  systemActiveMinutes: number;
  totalBreakMinutes: number;
  loginCount: number;
  autoClockedIn: boolean;
  autoClockedOut?: boolean;
  shiftName: string;
  location?: string | null;
  notes?: string | null;
  sessions?: AttendanceSession[];
}

export interface TodayRosterKPIs {
  presentCount: number;
  lateCount: number;
  onLeaveCount: number;
  absentPendingCount: number;
  totalStaff: number;
}

export interface TodayAttendanceResponse {
  date: string;
  kpis: TodayRosterKPIs;
  roster: TodayRosterItem[];
  currentStaff: {
    id: number;
    name: string;
    email: string;
    role: string;
    userType: string;
    department: string;
    initials: string;
    color: string;
  } | null;
  currentAttendance: TodayRosterItem | null;
  settings: AttendanceSettings;
  canViewAllStaff?: boolean;
}

export interface AttendanceReportResponse {
  dateRange: { startDate: string; endDate: string };
  kpis: {
    totalPunches: number;
    onTimeCount: number;
    lateCount: number;
    punctualityRate: number;
    totalWorkedHours: string;
  };
  staffList: { id: number; name: string; department: string; role: string; initials: string; color: string }[];
  records: (AttendanceLog & { staff_name: string; department: string; role: string; initials: string; color: string })[];
}

export interface LeadLog {
  id: string;
  type: 'Note' | 'Call' | 'Email' | 'Quote' | 'System' | 'WhatsApp' | 'Chat';
  content: string;
  timestamp: string; // ISO String
  sender?: string;
}

export interface Expense {
  id: string;
  title: string;
  amount: number;
  category: 'Rent' | 'Salaries' | 'Software' | 'Marketing' | 'Office Supplies' | 'Utilities' | 'Other';
  date: string;
  paymentMethod: 'Bank Transfer' | 'Cash' | 'Credit Card' | 'UPI';
  status: 'Paid' | 'Pending' | 'Verified' | 'Rejected' | 'Unpaid';
  notes?: string;
  receiptUrl?: string;
}

export interface AuditLog {
  id: string;
  action: string; // e.g., "Deleted Lead", "Updated Staff"
  module: string; // e.g., "Leads", "Staff", "Finance"
  performedBy: string; // User Name
  details: string;
  timestamp: string;
  severity: 'Info' | 'Warning' | 'Critical';
  staffId?: number | string;
  staffName?: string;
  entityType?: string;
  entityId?: string;
  changes?: Record<string, { old: any; new: any }> | string;
}

export interface Lead {
  id: string;                      // Internal UUID from DB
  leadNumber?: number;             // DB AUTO_INCREMENT number → displayed as LD-0001
  packageId?: string;              // Source package that generated this lead (for admin linkage)
  name: string;
  email: string;
  phone: string;
  location?: string;               // Added for PDF generation
  destination: string;
  startDate?: string;
  endDate?: string;                // Travel end date
  travelers: string;
  budget: string;
  type: string;
  status: 'New' | 'Warm' | 'Hot' | 'Cold' | 'Offer Sent' | 'Converted';
  priority: 'High' | 'Medium' | 'Low';
  potentialValue: number;
  addedOn: string;
  source: string;
  preferences?: string;
  notes?: string;
  logs: LeadLog[];
  avatarColor?: string;
  assignedTo?: number;             // Primary Staff ID
  assignedStaffIds?: number[];     // Multi-Staff IDs
  whatsapp?: string;               // WhatsApp Number
  isWhatsappSame?: boolean;
  aiScore?: number;                // 0-100
  aiSummary?: string;
  serviceType?: ServiceType;       // Type of service requested
  paxAdult?: number;               // Number of adults
  paxChild?: number;               // Number of children
  paxInfant?: number;              // Number of infants
  residentialAddress?: string;     // Residential Address
  officeAddress?: string;          // Office Address
  partnerId?: string;              // Partner Referral ID
  partnerName?: string;
  partnerCompanyName?: string;
  
  // NEW: Lead CRM Carry Forward Fields
  altPhone?: string;           // Alternate Phone Number

  // Returning Customer Auto-Link Fields (Rank 1 / Rank 4)
  customerId?: string;             // Linked customer profile ID (auto-matched by phone)
  isReturningCustomer?: boolean;   // true when phone matched an existing customer record
  // UI-only fields populated from the leads-with-logs JOIN (not stored on Lead itself):
  matchedCustomerName?: string;         // Name of the matched customer
  matchedCustomerType?: string;         // 'New' | 'Returning' | 'VIP'
  matchedCustomerBookingsCount?: number; // How many past bookings they have

  // Customer Self-Service Trip Details Form Link
  tripFormToken?: string;
  tripFormStatus?: 'Not Sent' | 'Sent' | 'Submitted' | 'Reviewed';

  // Lead → Booking conversion lock (stored in DB, read back on getLeads)
  convertedBookingId?: string;          // UUID of the booking this lead was converted into; set on conversion, cleared when booking is deleted
}

export interface CustomerPreference {
  dietary: string[]; // e.g. ['Vegan', 'Nut-Free']
  flight: string[]; // e.g. ['Aisle Seat', 'Forward Cabin']
  accommodation: string[]; // e.g. ['King Bed', 'High Floor']
}

export interface CustomerNote {
  id: string;
  text: string;
  date: string;
  author: string;
  isPinned?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  location?: string;
  type: 'New' | 'Returning' | 'VIP';
  status: 'Active' | 'Inactive';
  totalSpent: number;
  bookingsCount: number;
  joinedDate: string;
  tags?: string[];
  lastActive?: string;
  preferences?: CustomerPreference;
  notes?: CustomerNote[];
  prefix?: string;
  anniversaryDate?: string;
  vacationMonth?: string;
  dob?: string;
  altPhone?: string;
  whatsapp?: string;
  isWhatsappSame?: boolean;
  address?: string;
  officeAddress?: string;
  billingAddress?: string;
  gstin?: string;
}

export type DataScopeLevel = 'assigned' | 'department' | 'all';

export interface StaffModulePermissions {
  view: boolean;
  manage: boolean;
  scope?: DataScopeLevel;
  features?: Record<string, boolean>;
}

export interface StaffPermissions {
  dashboard: StaffModulePermissions;
  leads: StaffModulePermissions;
  customers: StaffModulePermissions;
  bookings: StaffModulePermissions;
  operations: StaffModulePermissions;  // Live Operations (separate from bookings)
  itinerary: StaffModulePermissions;
  inventory: StaffModulePermissions;   // Packages
  masters: StaffModulePermissions;
  vendors: StaffModulePermissions;
  finance: StaffModulePermissions;     // Accounts & Expenses
  invoices: StaffModulePermissions;    // Invoices & Payment Approvals
  proposals: StaffModulePermissions;   // Proposals (separate from leads)
  marketing: StaffModulePermissions;
  staff: StaffModulePermissions;
  reports: StaffModulePermissions;     // Analytics
  audit: StaffModulePermissions;       // Audit Logs only
  settings: StaffModulePermissions;    // Settings (was incorrectly under audit)
  cms: StaffModulePermissions;         // CMS and Content
  partners: StaffModulePermissions;    // B2B Partners
  memberships: StaffModulePermissions; // Memberships
  testimonials: StaffModulePermissions;// Testimonials
  // Granular Submodules & Pages
  inbox?: StaffModulePermissions;
  attendance?: StaffModulePermissions;
  analytics?: StaffModulePermissions;
  car_rental?: StaffModulePermissions;
  kyc?: StaffModulePermissions;
  coupons?: StaffModulePermissions;
  marketing_logs?: StaffModulePermissions;
  accounts?: StaffModulePermissions;
  expenses?: StaffModulePermissions;
  finance_verification?: StaffModulePermissions;
  team_performance?: StaffModulePermissions;
  productivity?: StaffModulePermissions;
  packages?: StaffModulePermissions;
  trending?: StaffModulePermissions;
  offer_banners?: StaffModulePermissions;
  training?: StaffModulePermissions;
  support_inbox?: StaffModulePermissions;
  [key: string]: StaffModulePermissions | undefined;
}

// ─── Organization & Hierarchy Masters ───
export interface Department {
  id: string;
  name: string;
  code: string;
  description?: string;
  status: 'Active' | 'Inactive';
  created_at?: string;
}

export interface Designation {
  id: string;
  department_id?: string;
  name: string;
  grade_level: 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6' | 'L7' | 'L8';
  default_discount_limit?: number;
  default_expense_limit?: number;
  status: 'Active' | 'Inactive';
  created_at?: string;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  city?: string;
  state?: string;
  address?: string;
  status: 'Active' | 'Inactive';
  created_at?: string;
}

export interface StaffMember {
  id: number;
  employeeCode?: string;
  employee_code?: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  userType: 'Staff' | 'Admin';
  department: string;
  designationId?: string;
  designation_id?: string;
  designationName?: string;
  designation_name?: string;
  gradeLevel?: 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6' | 'L7' | 'L8' | string;
  grade_level?: 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6' | 'L7' | 'L8' | string;
  reportingToId?: number | null;
  reporting_to_id?: number | null;
  managerName?: string;
  manager_name?: string;
  managerEmail?: string;
  manager_email?: string;
  managerCode?: string;
  manager_code?: string;
  branchId?: string;
  branch_id?: string;
  branchName?: string;
  branch_name?: string;
  employmentStatus?: 'Active' | 'On Leave' | 'Resigned' | 'Vacant' | 'Inactive';
  employment_status?: 'Active' | 'On Leave' | 'Resigned' | 'Vacant' | 'Inactive';
  status: 'Active' | 'Inactive';
  lastActive: string;
  initials: string;
  color: string;
  currentSessionId?: string; // For single session enforcement
  permissions?: StaffPermissions;
  queryScope?: 'Show Assigned Query Only' | 'Show Department Queries' | 'Show All Queries';
  whatsappScope?: 'Assigned Queries Messages' | 'Department Messages' | 'All Messages';
  joinedDate?: string;
  // Attendance
  attendanceStatus?: 'Present' | 'Absent' | 'On Field' | 'Remote' | 'On Leave';
  currentLocation?: string;
  checkInTime?: string;
}

export interface DailySlot {
  id?: string;
  date: string; // YYYY-MM-DD
  assetId: string;
  assetType: 'Tour' | 'Car' | 'Bus';
  capacity: number;
  booked: number;
  price: number;
  isBlocked: boolean;
}

export interface VendorService {
  id: string;
  name: string;
  unit: string;
  baseCost: number;
  markupType: 'Percentage' | 'Fixed';
  markupValue: number;
  sellingPrice: number;
  status: 'Active' | 'Inactive';
}

export interface VendorDocument {
  id: string;
  name: string;
  type: 'Contract' | 'License' | 'ID' | 'Insurance' | 'Other';
  expiryDate?: string;
  url: string;
  status: 'Valid' | 'Expired' | 'Pending';
  uploadDate: string;
}

export interface VendorTransaction {
  id: string;
  date: string;
  description: string;
  amount: number;
  type: 'Credit' | 'Debit';
  reference?: string;
  status?: 'Pending' | 'Verified' | 'Rejected';
}

export interface VendorNote {
  id: string;
  text: string;
  date: string;
  author: string;
}

export interface Vendor {
  id: string;
  name: string;
  category: 'Hotel' | 'Transport' | 'Guide' | 'Activity' | 'DMC';
  subCategory?: 'Flight' | 'Bus' | 'Taxi/Cab' | 'Other';
  location: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  rating: number;
  contractStatus: 'Active' | 'Expiring' | 'Reviewing' | 'Blacklisted';
  contractExpiryDate?: string;
  logo: string;

  totalSales: number;
  totalCommission: number;
  balanceDue: number;

  bankDetails?: {
    accountName: string;
    accountNumber: string;
    bankName: string;
    ifsc: string;
    upiId?: string;
    upiNumber?: string;
  };

  services: VendorService[];
  documents: VendorDocument[];
  transactions: VendorTransaction[];
  notes: VendorNote[];
  createdAt?: string;
  timeliness?: number | null;
  value?: number | null;
  expiringSoon?: boolean;
  linkedBookingIds?: string[];
}

// --- New Features Types ---

export interface AccountTransaction {
  id: string;
  date: string;
  type: 'Credit' | 'Debit';
  amount: number;
  status?: 'Pending' | 'Confirmed' | 'Rejected';
  description: string;
  reference?: string;
}

export interface Account {
  id: string;
  name: string;
  type: 'Agent' | 'Corporate';
  companyName: string;
  email: string;
  phone: string;
  location: string;
  currentBalance: number; // Wallet Balance (Positive = Funds Available)
  status: 'Active' | 'Inactive' | 'Blocked';
  logo: string;
  transactions: AccountTransaction[];
}

export interface ChatMessage {
  id: string;
  text: string;
  sender: 'User' | 'System' | 'Lead';
  timestamp: string;
}

export interface Campaign {
  id: string;
  name: string;
  type: 'Email' | 'WhatsApp' | 'SMS';
  audience: 'Leads' | 'Customers' | 'Agents';
  status: 'Draft' | 'Scheduled' | 'Sent';
  metrics: {
    sent: number;
    opened: number;
    clicked: number;
  };
}

// --- Master Data Types ---

export type MasterLocationType = 'City' | 'State' | 'Country';

export interface MasterLocation {
  id: string;
  name: string;
  type: MasterLocationType;
  region: string;
  state?: string;
  country?: string;
  countryCode?: string;
  currency?: string;
  image?: string;
  status: 'Active' | 'Inactive';
}

export interface MasterHotel {
  id: string;
  name: string;
  locationId: string;
  rating: number;
  amenities: string[];
  pricePerNight: number;
  image?: string;
  address?: string;
  status: 'Active' | 'Inactive';
}

export interface MasterActivity {
  id: string;
  name: string;
  locationId: string;
  duration: string;
  cost: number;
  category: 'Sightseeing' | 'Adventure' | 'Cultural' | 'Leisure' | 'Other';
  image?: string;
  status: 'Active' | 'Inactive';
}

export type MasterTransportType = 'Sedan' | 'SUV' | 'Hatchback' | 'Bus' | 'Tempo Traveller' | 'Train' | 'Flight';

export interface MasterTransport {
  id: string;
  name: string;
  type: MasterTransportType;
  capacity: number;
  baseRate: number;
  rateType?: 'per_day' | 'per_km';
  image?: string;
  status: 'Active' | 'Inactive';
}

export interface MasterPlanDay {
  day: number;
  title: string;
  activities: string[];
  hotelId?: string;
  transportId?: string;
}

export interface MasterPlan {
  id: string;
  title: string;
  duration: number;
  locationId: string;
  days: MasterPlanDay[];
  estimatedCost: number;
  status: 'Active' | 'Draft';
}

// --- Lead Management 2.0 Types ---

export type ServiceType =
  | 'Activities only'
  | 'Flight only'
  | 'Full package'
  | 'Hotel + Flight'
  | 'Hotel + Transport'
  | 'Hotel only'
  | 'Transport only'
  | 'Visa only';

export const SERVICE_TYPES: ServiceType[] = [
  'Activities only',
  'Flight only',
  'Full package',
  'Hotel + Flight',
  'Hotel + Transport',
  'Hotel only',
  'Transport only',
  'Visa only'
];

export type FollowUpType = 'Call' | 'Email' | 'Meeting' | 'WhatsApp';
export type FollowUpStatus = 'Scheduled' | 'Done' | 'Pending' | 'Overdue' | 'Cancelled';

export interface FollowUp {
  id: string;
  leadId: string;
  leadName?: string; // Added for display
  type: FollowUpType;
  description: string; // Used as notes
  scheduledAt: string; // ISO String
  reminderEnabled: boolean;
  status: FollowUpStatus;
  priority?: 'High' | 'Medium' | 'Low';
  createdAt: string;
  completedAt?: string;
  assignedTo?: number; // Staff ID
  notes?: string; // Optional alias if needed, or stick to description
}

export type ProposalTierType = 'Budget' | 'Standard' | 'Deluxe' | 'Luxury' | 'Custom';

export interface Proposal {
  id: string;
  leadId: string;
  title: string;
  status: 'Draft' | 'Sent' | 'Accepted' | 'Rejected';
  options: ProposalOption[];
  createdAt: string;
  validUntil?: string;
  // Quotation Versioning (Phase 2.1)
  version?: string;          // e.g. "v1", "v2"
  revisionNumber?: number;   // 1, 2, 3
  parentId?: string;         // Root proposal ID for revision lineage
  revisionNote?: string;     // e.g. "Client requested 4-star upgrade"
}

export interface ProposalOption {
  id: string;
  name: string; // e.g: "Luxury", "Standard"
  tier?: ProposalTierType;
  hotelStarRating?: '3 Star' | '4 Star' | '5 Star' | 'Boutique / Heritage';
  description?: string;
  price: number;
  items: string[]; // List of hotel IDs or Names (Legacy)
  hotels: string[]; // List of hotel IDs
  activities: string[]; // List of activity IDs
  inclusions: string[];
  exclusions: string[];
  image?: string;
}

// --- Hotel Availability Automation Types (Phase 3) ---

export type HotelAvailabilityStatus = 'Pending' | 'Available' | 'Sold Out' | 'Alternative Offered' | 'Cancelled';

export interface HotelAvailabilityRequest {
  id: string;
  hotelId?: string;
  hotelName: string;
  hotelEmail?: string;
  hotelPhone?: string;
  proposalId?: string;
  leadId?: string;
  guestName?: string;
  destination?: string;
  checkInDate?: string;
  checkOutDate?: string;
  roomCategory?: string;
  roomCount: number;
  mealPlan: 'EP (Room Only)' | 'CP (Breakfast)' | 'MAP (Breakfast + Dinner)' | 'AP (All Meals)' | string;
  adults: number;
  children: number;
  status: HotelAvailabilityStatus;
  token: string;
  hotelNotes?: string;
  agentNotes?: string;
  offeredAlternative?: string;
  respondedBy?: string;
  respondedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

// --- Pricing Engine Types ---

export type PricingCategory = 'Hotel' | 'Activity' | 'Transport' | 'Visa' | 'Flight' | 'Guide' | 'DMC' | 'Other';
export type CurrencyCode = 'INR' | 'USD' | 'AED' | 'EUR' | 'GBP';

export interface PricingItem {
  id: string;
  name: string;
  category: PricingCategory;
  quantity: number;
  netCost: number;
  baseMarkupPercent: number;
  extraMarkupFlat: number;
  sellPrice: number; // Auto-calculated: netCost * (1 + baseMarkupPercent/100) + extraMarkupFlat
}

export type TaxMode = 'total' | 'markup' | 'none';
export interface TaxConfig {
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  tcsPercent: number;
  gstOnTotal: boolean; // Legacy flag: true -> GST on total, false -> none unless taxMode='markup'
  taxMode?: TaxMode;   // 'total' (GST on full package), 'markup' (GST on margin only), 'none'
}

export const DEFAULT_TAX_CONFIG: TaxConfig = {
  cgstPercent: 2.5,
  sgstPercent: 2.5,
  igstPercent: 0,
  tcsPercent: 0,
  gstOnTotal: true,
  taxMode: 'total'
};

export interface ItineraryPricing {
  items: PricingItem[];
  currency: CurrencyCode;
  taxes: TaxConfig;
  subtotal: number;
  taxAmount: number;
  grandTotal: number;
}

// --- Room Sharing / Occupancy Types ---

export type RoomSharingType = 'Single' | 'Double' | 'Triple' | 'Quad';

export interface RoomSharingOption {
  id: RoomSharingType;
  label: string;
  shortLabel: string;
  capacity: number;
  description: string;
  bedSetup: string;
}

export const ROOM_SHARING_OPTIONS: RoomSharingOption[] = [
  {
    id: 'Double',
    label: 'Double Sharing (2 Guests / Room)',
    shortLabel: 'Double Sharing',
    capacity: 2,
    description: 'Standard double or twin sharing arrangement',
    bedSetup: '1 King/Queen Bed or 2 Twin Beds'
  },
  {
    id: 'Triple',
    label: 'Triple Sharing (3 Guests / Room)',
    shortLabel: 'Triple Sharing',
    capacity: 3,
    description: 'Room shared by 3 guests with an extra bed / mattress included',
    bedSetup: '1 Double Bed + 1 Extra Bed/Mattress (or 3 Single Beds)'
  },
  {
    id: 'Single',
    label: 'Single Occupancy (1 Guest / Room)',
    shortLabel: 'Single Sharing',
    capacity: 1,
    description: 'Private room for solo traveler',
    bedSetup: '1 Double/Single Bed'
  },
  {
    id: 'Quad',
    label: 'Quad Sharing (4 Guests / Room)',
    shortLabel: 'Quad Sharing',
    capacity: 4,
    description: 'Family room or suite shared by 4 guests',
    bedSetup: '2 Double Beds or 4 Single Beds'
  }
];

// --- Additional Master Data Types ---

export interface MasterRoomType {
  id: string;
  name: string;
  description?: string;
  image?: string;
  status: 'Active' | 'Inactive';
}

export type MealPlanCode = 'EP' | 'CP' | 'MAP' | 'AP' | 'AI';

export interface MasterMealPlan {
  id: string;
  code: MealPlanCode;
  name: string;
  description: string;
  image?: string;
  status: 'Active' | 'Inactive';
}

export const MEAL_PLAN_DESCRIPTIONS: Record<MealPlanCode, string> = {
  'EP': 'Room only, no meals included',
  'CP': 'Breakfast included',
  'MAP': 'Breakfast and Dinner included',
  'AP': 'All three meals included',
  'AI': 'All meals, snacks, and beverages included'
};

export interface MasterLeadSource {
  id: string;
  name: string;
  category?: 'Organic' | 'Paid' | 'Referral' | 'Direct';
  image?: string;
  status: 'Active' | 'Inactive';
}

export type TermsCategory = 'Booking & Payment' | 'Pricing & Inclusions' | 'Cancellation Policy' | 'Travel Insurance' | 'Other';

export interface MasterTermsTemplate {
  id: string;
  title: string;
  image?: string;
  category: TermsCategory;
  content: string; // Rich text HTML content
  isDefault: boolean;
  status: 'Active' | 'Inactive';
}

// --- Workflow Status Types ---

export interface WorkflowStatus {
  id: string;
  name: string;
  color: string; // Hex color code
  order: number;
  showOnDashboard: boolean;
  requiresNote: boolean;
  isActive: boolean;
}

// --- CMS Types ---

export interface CMSBanner {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  ctaText: string;
  ctaLink: string;
  isActive: boolean;
}

export interface CMSTestimonial {
  id: string;
  customerName: string;
  location: string;
  rating: number; // 1-5
  text: string;
  avatarUrl?: string; // Optional
  isActive: boolean;
}

export interface CMSGalleryImage {
  id: string;
  title: string;
  imageUrl: string;
  category: 'Landscape' | 'Hotel' | 'Activity' | 'Other';
  // Enhanced fields (v2)
  tag?: string;
  linkUrl?: string;
  featured?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}

export interface CMSPost {
  id: string;
  title: string;
  slug: string; // url-friendly-title
  excerpt: string;
  content: string; // HTML or Markdown
  coverImage: string;
  author: string;
  publishedDate: string;
  status: 'Draft' | 'Published';
  tags: string[];
}

// --- Trending Destinations ---
export interface TrendingDestination {
  id: string;
  name: string;
  country?: string;
  region?: string;
  imageUrl: string;
  badge?: string;
  badgeColor?: string;
  statLabel?: string;
  packageCount?: number;
  sortOrder?: number;
  isActive?: boolean;
  packageIds?: string[];
}

// --- Offer / Promotional Banners ---
export interface OfferBanner {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl: string;
  linkUrl?: string;
  badgeText?: string;
  tagList?: string;
  sortOrder?: number;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

// --- Productivity Features Types ---

// User Activity Tracking
export interface UserActivity {
  id: string;
  staffId: number;
  staffName: string;
  action: string;
  module: string;
  details?: string;
  timestamp: string;
}

// Task Management
export type TaskStatus = 'Pending' | 'In Progress' | 'Completed' | 'Overdue';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export interface Task {
  id: string;
  title: string;
  description?: string;
  assignedTo: number | string;
  assignedBy: number | string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;
  createdAt: string;
  completedAt?: string;
  completedBy?: string;        // Fix #11: who completed this task
  completionNote?: string;     // Fix #14: note added on completion
  relatedLeadId?: string;
  relatedBookingId?: string;
  category?: string;
  source?: 'playbook' | 'manual'; // Fix #1, #25: distinguish auto-generated vs custom tasks
  isRecurring?: boolean;
  repeatFrequency?: 'daily' | 'weekly' | 'custom_days' | 'monthly';
  repeatDays?: string[];
  repeatInterval?: number;
  repeatRule?: string;
}

// Daily Targets
export interface DailyTarget {
  id: string;
  staffId: number;
  date: string;
  targetLeads: number;
  targetCalls: number;
  targetConversions: number;
  targetBookings: number;
  actualLeads: number;
  actualCalls: number;
  actualConversions: number;
  actualBookings: number;
}

// Performance Metrics (calculated, not stored)
export interface PerformanceMetrics {
  staffId: number;
  staffName: string;
  period: 'daily' | 'weekly' | 'monthly';
  leadsHandled: number;
  callsMade: number;
  conversions: number;
  bookingsCreated: number;
  revenue: number;
  targetAchievement: number; // percentage
  avgResponseTime: number; // minutes
}

// Time Tracking
export interface TimeSession {
  id: string;
  staffId: number;
  taskId?: string;
  startTime: string;
  endTime?: string;
  duration: number; // milliseconds
  idleTime: number; // milliseconds of detected idle
  status: 'Active' | 'Paused' | 'Completed';
  notes?: string;
}

// Auto-Assignment Rules
export type AssignmentStrategy = 'round-robin' | 'workload' | 'specialty' | 'manual';

export interface AssignmentRule {
  id: string;
  name: string;
  isActive: boolean;
  strategy: AssignmentStrategy;
  triggerOn: 'new-lead' | 'new-booking' | 'new-task';
  eligibleStaffIds: number[]; // Empty means all active staff
  priority: number; // Lower = higher priority
  conditions?: {
    leadSource?: string[];
    packageId?: string[];
    minValue?: number;
    maxValue?: number;
  };
  createdAt: string;
  updatedAt: string;
}

// --- Membership Types ---

export interface MembershipPlan {
  id: string;
  name: string;
  tier: 'Bronze' | 'Silver' | 'Gold';
  pricePerMonth: number;
  pricePerQuarter: number;
  pricePerHalfYear: number;
  pricePerYear: number;
  discountType: 'Percentage' | 'Flat_Amount';
  discountPercent: number;   // Flat discount percentage
  discountFlat: number;      // Flat discount fixed amount (₹)
  hotelDiscount: number;     // Extra hotel-specific discount
  tourDiscount: number;      // Extra tour-specific discount
  flightDiscount: number;    // Extra flight-specific discount
  cabDiscount: number;       // Extra cab/taxi-specific discount
  perks: string[];           // Editable list of perk strings
  color: string;             // Hex color for tier badge display
  isActive: boolean;
  showOnHomepage?: boolean;  // Whether this plan is shown in the public homepage membership section
}

export interface CustomerMembership {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  planId: string;
  planName: string;
  tier: 'Bronze' | 'Silver' | 'Gold';
  status: 'Active' | 'Suspended' | 'Expired' | 'Pending' | 'Cancelled';
  billingCycle: 'Monthly' | 'Quarterly' | '6 Months' | 'Yearly';
  pricePaid: number;
  enrolledOn: string;        // YYYY-MM-DD
  expiresOn: string;         // YYYY-MM-DD (calculated dynamically)
  discountType: 'Percentage' | 'Flat_Amount';
  discountPercent: number;   // Snapshot of plan discount percent at enrollment time
  discountFlat: number;      // Snapshot of plan flat discount amount at enrollment time
  hotelDiscount: number;
  tourDiscount: number;
  flightDiscount: number;
  cabDiscount: number;
  notes?: string;
  enrolledBy?: string;       // Staff name who enrolled the customer
}

// ─── B2B Partner Portal Types ───

export type PartnerStatus = 'Pending Approval' | 'Active' | 'Blocked';
export type CommissionType = 'Percentage' | 'Flat_Amount';
export type PartnerCommissionStatus = 'Pending' | 'Approved' | 'Paid' | 'Rejected';

export interface Partner {
  id: string;
  name: string;
  email: string;
  phone: string;
  companyName: string;
  location?: string;
  status: PartnerStatus;
  commissionType: CommissionType;
  commissionValue: number;       // Percentage (e.g. 5) or Flat amount (e.g. 500)
  cabCommissionType?: CommissionType;
  cabCommissionValue?: number;
  busCommissionType?: CommissionType;
  busCommissionValue?: number;
  trainCommissionType?: CommissionType;
  trainCommissionValue?: number;
  flightCommissionType?: CommissionType;
  flightCommissionValue?: number;
  totalEarnings: number;         // Lifetime earnings
  pendingPayout: number;         // Unpaid approved commissions
  totalLeadsSubmitted: number;   // Total leads submitted
  totalBookingsConverted: number;// Converted bookings
  joinedDate: string;            // ISO date string
  notes?: string;
  bankDetails?: {
    accountName: string;
    accountNumber: string;
    bankName: string;
    ifsc: string;
    upiId?: string;
  };
  // Auth – populated on login, not stored in DB response
  passwordHash?: string;
}

export interface PartnerCommission {
  id: string;
  partnerId: string;
  partnerName?: string;          // Joined from partners table
  bookingId: string;
  bookingTitle?: string;         // Joined from bookings table
  customerName?: string;         // Joined from bookings table
  bookingAmount: number;
  commissionType: CommissionType;
  commissionRate: number;        // Rate snapshot at commission creation time
  commissionAmount: number;      // Actual calculated commission
  status: PartnerCommissionStatus;
  createdAt: string;
  paidAt?: string;
  notes?: string;
}

export interface PartnerLead {
  id: string;
  partnerId: string;
  leadId: string;                // FK to main leads table
  leadName: string;
  destination: string;
  leadStatus: string;            // Mirrors the main lead status
  submittedAt: string;
  convertedToBooking: boolean;
  bookingId?: string;
}

// ─── Coupon Manager Types ───

export interface Coupon {
  id: string;
  code: string;
  type: 'ToursOnly' | 'MultiCategory';
  discountType: 'Percentage' | 'Price';
  discountValue: number;
  minBookingAmount?: number;
  validFrom?: string; // YYYY-MM-DD
  validTo?: string;   // YYYY-MM-DD
  status: 'Active' | 'Inactive' | 'Expired';
  isUsed: boolean;
  useCount: number;
  downloadCount?: number; // tracks how many times this coupon was downloaded as image/PDF
  createdAt?: string;
  updatedAt?: string;
}

export interface DailyMarketingLog {
  id: string;
  date: string;              // YYYY-MM-DD
  staffId: number;           // Mapped to staff_id in DB
  staffName?: string;        // Mapped for display
  momentumScore: number;     // calculated
  rating: 'sluggish' | 'steady' | 'high-momentum' | 'unstoppable';
  emailsSent: number;
  socialDms: number;
  callsMade: number;
  followUps: number;
  proposalsSent: number;
  dealsClosed: number;
  revenueGenerated: number;
  metaSpend: number;
  metaLeads: number;
  adCreativeNotes?: string;
  dailySummary?: string;
  keyLearnings?: string;
  createdAt?: string;
  updatedAt?: string;
  taggedLeads?: string[];     // Lead IDs tagged in this log
  taggedBookings?: string[];  // Booking IDs tagged in this log
  comments?: LogComment[];    // Comments on this log
  reactions?: LogReaction[];  // Reactions on this log
}

export interface MarketingTarget {
  id: string;
  staffId: number;
  date: string;              // YYYY-MM-DD
  targetEmails: number;
  targetDms: number;
  targetCalls: number;
  targetSpend: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface LogComment {
  id: string;
  logId: string;
  staffId: number;
  staffName?: string;
  commentText: string;
  createdAt?: string;
}

export interface LogReaction {
  id: string;
  logId: string;
  staffId: number;
  reactionType: string;
  createdAt?: string;
}

export interface InAppNotification {
  id: string;
  staffId: number;
  senderId: number;
  senderName?: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt?: string;
}

export interface ReportHistoryItem {
  id: string;
  report_type: string;
  file_name: string;
  file_format: 'csv' | 'xlsx' | 'json';
  record_count: number;
  file_size_kb: number;
  generated_by: string;
  filters_applied?: {
    startDate?: string;
    endDate?: string;
    preset?: string;
    status?: string;
    paymentStatus?: string;
    search?: string;
    [key: string]: any;
  } | string;
  created_at: string;
  updated_at?: string;
}

export type ReportEntityKey = 
  | 'bookings'
  | 'leads'
  | 'customers'
  | 'expenses'
  | 'invoices'
  | 'daily_inventory'
  | 'vendors'
  | 'car_bookings'
  | 'partners'
  | 'staff_members'
  | 'audit_logs'
  | 'packages';

export interface ReportEntityMeta {
  key: ReportEntityKey;
  label: string;
  category: 'Sales & CRM' | 'Finance & Billing' | 'Operations & Inventory' | 'Team & System';
  icon: string;
  color: string;
  table: string;
  description: string;
  badgeBg: string;
  badgeText: string;
  countKey?: string;
}


// ─── INCENTIVE MANAGEMENT SYSTEM TYPES ───

export interface TargetSlab {
  min_pct: number;
  max_pct: number;
  rate_pct: number;
  label: string;
}

export interface KPIMultiplier {
  min_score: number;
  max_score: number;
  multiplier: number;
  label: string;
}

export interface IncentivePlan {
  id: string;
  name: string;
  description?: string;
  effective_from: string;
  effective_to?: string;
  maximum_booking_percentage: number;
  gp_protection_percentage: number;
  status: 'Active' | 'Inactive';
  version: string;
  created_by?: string;
  created_at?: string;
  rules?: IncentiveRule[];
}

export interface IncentiveRule {
  id: string;
  plan_id: string;
  department: string;
  role: string;
  incentive_type: 'percentage' | 'fixed';
  percentage: number;
  fixed_amount: number;
  kpi_dependency: boolean | number;
  target_dependency: boolean | number;
  slabs_json?: string | TargetSlab[];
  kpi_weights_json?: any;
  kpi_multipliers_json?: string | KPIMultiplier[];
  priority: number;
  status: 'Active' | 'Inactive';
  version: string;
}

export interface IncentiveRun {
  id: string;
  run_number: string;
  period_start: string;
  period_end: string;
  month_year: string;
  incentive_plan_id: string;
  incentive_plan_version: string;
  total_bookings: number;
  eligible_bookings: number;
  excluded_bookings: number;
  total_booking_value: number;
  total_gross_profit: number;
  maximum_capacity: number;
  gp_protection_limit: number;
  total_incentive: number;
  status: 'DRAFT' | 'CALCULATED' | 'UNDER_REVIEW' | 'LEAD_APPROVED' | 'FINANCE_APPROVED' | 'FINAL_APPROVED' | 'READY_FOR_PAYMENT' | 'PAID' | 'LOCKED' | 'REJECTED';
  created_by?: string;
  lead_approved_by?: string;
  lead_approved_at?: string;
  finance_approved_by?: string;
  finance_approved_at?: string;
  final_approved_by?: string;
  final_approved_at?: string;
  notes?: string;
  validation_flags?: {
    withinCeiling?: boolean;
    ceilingDifference?: string;
    warning?: string | null;
  };
  created_at: string;
  finalized_at?: string;
}

export interface IncentiveLedgerItem {
  id: string;
  incentive_run_id: string;
  booking_id: string;
  booking_number?: number;
  employee_id: number;
  department: string;
  role: string;
  incentive_type: string;
  booking_value: number;
  eligible_value: number;
  supplier_cost: number;
  gross_profit: number;
  applicable_rate: number;
  gross_incentive: number;
  kpi_score: number;
  kpi_multiplier: number;
  target_achievement: number;
  target_multiplier: number;
  bonus: number;
  deduction: number;
  adjustment: number;
  final_incentive: number;
  incentive_plan_id: string;
  incentive_plan_version: string;
  rule_id: string;
  rule_version: string;
  period: string;
  status: string;
  calculation_trace?: any;
  employee_name?: string;
  employee_email?: string;
  customer_name?: string;
  tour_title?: string;
  booking_date?: string;
  created_at: string;
}

export interface IncentiveEmployeeSummary {
  id: string;
  incentive_run_id: string;
  employee_id: number;
  department: string;
  role: string;
  month_year: string;
  eligible_business: number;
  booking_count: number;
  monthly_target: number;
  target_achievement_pct: number;
  target_slab_rate: number;
  kpi_score: number;
  kpi_multiplier: number;
  base_incentive: number;
  kpi_adjustment: number;
  target_adjustment: number;
  performance_bonus: number;
  deduction: number;
  manual_adjustment: number;
  reversal: number;
  final_payable: number;
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'HOLD';
  payment_status: 'UNPAID' | 'PROCESSING' | 'PAID';
  employee_name?: string;
  employee_email?: string;
  initials?: string;
  color?: string;
  created_at: string;
}

export interface IncentiveAdjustment {
  id: string;
  employee_id: number;
  booking_id?: string;
  incentive_run_id?: string;
  original_ledger_id?: string;
  adjustment_type: 'BONUS' | 'DEDUCTION' | 'CORRECTION' | 'REVERSAL' | 'CLAWBACK';
  amount: number;
  reason: string;
  supporting_document?: string;
  created_by: string;
  approved_by?: string;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'APPLIED';
  employee_name?: string;
  employee_dept?: string;
  created_at: string;
}

export interface IncentivePayout {
  id: string;
  batch_number: string;
  incentive_run_id: string;
  employee_id: number;
  amount: number;
  payment_status: 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'ON_HOLD';
  payment_reference?: string;
  payment_date?: string;
  payment_method?: string;
  processed_by?: string;
  notes?: string;
  is_locked: boolean | number;
  employee_name?: string;
  employee_dept?: string;
  run_number?: string;
  month_year?: string;
  created_at: string;
}

export interface IncentiveDispute {
  id: string;
  employee_id: number;
  incentive_run_id?: string;
  ledger_id?: string;
  reason: string;
  status: 'SUBMITTED' | 'UNDER_REVIEW' | 'RESOLVED' | 'REJECTED';
  resolution_notes?: string;
  resolved_by?: string;
  resolved_at?: string;
  created_at: string;
}

// ─── Hierarchy & Reporting Types ───
export interface HierarchyManager {
  id: number;
  name: string;
  email: string;
  role: string;
  grade_level: string;
  department?: string;
  branch_name?: string;
  employee_code?: string;
  status: string;
  employment_status?: string;
  is_direct_manager?: boolean;
  steps_climbed?: number;
  vacancy_bypassed?: boolean;
  is_fallback_apex?: boolean;
  max_discount_limit?: number;
  max_expense_limit?: number;
}

export interface HierarchyChainItem {
  id: number;
  name: string;
  email: string;
  role: string;
  grade_level: string;
  department?: string;
  branch_name?: string;
  employee_code?: string;
  status: string;
  employment_status: string;
  is_active: boolean;
  max_discount_limit: number;
  max_expense_limit: number;
}

export interface HierarchyDownline {
  manager_id: number;
  ids: number[];
  direct_count: number;
  total_downline_count: number;
  directReports: Array<StaffMember & { level: number; is_active: boolean }>;
  allReports: Array<StaffMember & { level: number; is_active: boolean }>;
}

export interface MyReportingResponse {
  staff: {
    id: number;
    name: string;
    email: string;
    role: string;
    grade_level: string;
    department?: string;
    employee_code?: string;
  };
  reporting_manager: HierarchyManager | null;
  downline: HierarchyDownline;
}

export interface ApproverResolution {
  approver: HierarchyManager;
  escalated: boolean;
  steps_climbed: number;
  reason: string;
}

export interface HRGrievance {
  id: string;
  staffId: number;
  staffName?: string;
  staffEmail?: string;
  department?: string;
  gradeLevel?: string;
  category: 'Manager Misconduct' | 'Harassment' | 'Policy Violation' | 'Compensation' | 'Work Environment' | 'Other';
  subject: string;
  description: string;
  isAnonymous: boolean | number;
  status: 'Submitted' | 'Under Review' | 'Resolved' | 'Dismissed';
  resolutionNotes?: string;
  resolvedBy?: number | null;
  resolvedByName?: string | null;
  resolvedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}


// ─── Multi-vendor Availability & Quote Requests (RFQ) ───
export type RfqServiceType = 'Hotel' | 'Transport' | 'DMC' | 'Activity';
export type RfqInviteStatus = 'Sent' | 'Viewed' | 'Available' | 'Not Available';
export type RfqPriceBasis = 'Total' | 'Per Night' | 'Per Day' | 'Per Person';

export interface AvailabilityInvite {
    id: string;
    rfqId: string;
    vendorId?: string | null;
    vendorName: string;
    vendorEmail?: string | null;
    vendorPhone?: string | null;
    status: RfqInviteStatus;
    quotedPrice: number | null;
    priceBasis: RfqPriceBasis;
    vendorRemark?: string | null;
    respondedBy?: string | null;
    emailStatus?: 'Sent' | 'Failed' | null;
    emailError?: string | null;
    sentAt?: string | null;
    viewedAt?: string | null;
    respondedAt?: string | null;
    expiresAt?: string | null;
    reminderCount: number;
    link: string | null;
}

export interface AvailabilityRfq {
    id: string;
    bookingId: string;
    serviceType: RfqServiceType;
    title?: string | null;
    destination?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    summaryLines: { label: string; value: string }[];
    notes?: string | null;
    status: 'Open' | 'Awarded' | 'Closed';
    awardedInviteId?: string | null;
    createdBy?: string | null;
    createdAt: string;
    invites: AvailabilityInvite[];
}

export interface PublicAvailabilityRfq {
    vendorName: string;
    serviceType: RfqServiceType;
    bookingRef: string;
    summaryLines: { label: string; value: string }[];
    notes?: string | null;
    status: RfqInviteStatus;
    quotedPrice: number | null;
    priceBasis: RfqPriceBasis;
    vendorRemark?: string | null;
    expiresAt?: string | null;
    closed: boolean;
    expired: boolean;
}


// ─── Customer Self-Service Trip Details Form ───
export interface TripPassenger {
  name: string;
  dob?: string;
  age?: number | string;
  gender?: 'Male' | 'Female' | 'Other' | string;
  aadhar_no?: string;
  mobile?: string;
  relation?: string;
  passport_no?: string;
}

export interface TripDetailForm {
  id: string;
  token: string;
  leadId?: string | null;
  bookingId?: string | null;
  customerId?: string | null;
  customerName?: string;
  salutation?: string;
  customerPhone?: string;
  whatsappNumber?: string;
  isWhatsappSame?: boolean;
  customerEmail?: string;
  dob?: string;
  residentialAddress?: string;
  officeAddress?: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  paxAdult: number;
  paxChild: number;
  paxInfant: number;
  childrenAges?: string;
  roomsCount: number;
  roomTypePreference?: string;
  pickupDropLocation?: string;
  travelBudget?: string;
  vehiclePreference?: string;
  hotelPreference?: string;
  mealPlanPreference?: string;
  foodPreference?: string;
  specialRequirements?: string;
  sightseeingPace?: 'Leisure' | 'Moderate' | 'Fast' | string;
  transportationMode?: string;
  flightTrainDetails?: string;
  additionalNotes?: string;
  passengers: TripPassenger[];
  appliedCouponCode?: string | null;
  couponDiscountAmount?: number;
  status: 'Pending' | 'Submitted' | 'Reviewed';
  submittedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface PublicTripDetailResponse {
  form: TripDetailForm;
  coupons: Array<{
    code: string;
    discount_type: 'Fixed' | 'Percentage' | string;
    discount_value: number;
    min_booking_amount?: number;
    valid_to?: string;
  }>;
  agency: {
    name: string;
    tagline: string;
    phone: string;
    email: string;
    supportWhatsapp: string;
  };
}
