
import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { PublicLayout } from './components/layouts/PublicLayout';

// Seamlessly migrate legacy bookmarked /#/path links to clean indexable /path
const HashRedirectNormalizer: React.FC = () => {
  const navigate = useNavigate();
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash && window.location.hash.startsWith('#/')) {
      const cleanPath = window.location.hash.slice(1);
      navigate(cleanPath, { replace: true });
    }
  }, [navigate]);
  return null;
};
import { AdminLayout } from './components/layouts/AdminLayout';
import { PartnerLayout } from './components/layouts/PartnerLayout';
import { DataProvider } from './context/DataContext';
import { AuthProvider } from './context/AuthContext';
import { PartnerAuthProvider } from './context/PartnerAuthContext';
import { CustomerAuthProvider } from './context/CustomerAuthContext';
import { SettingsProvider } from './context/SettingsContext';
import { ToastProvider } from './components/ui/Toast';
import { ConfirmProvider } from './components/ui/ConfirmDialog';

import { CustomerGuard } from './components/customer/CustomerGuard';

// Lazy load pages to reduce initial bundle size
const Home = lazy(() => import('./pages/Home').then(module => ({ default: module.Home })));
const Packages = lazy(() => import('./pages/Packages').then(module => ({ default: module.Packages })));
const PackageDetail = lazy(() => import('./pages/PackageDetail').then(module => ({ default: module.PackageDetail })));
const About = lazy(() => import('./pages/About').then(module => ({ default: module.About })));
const Contact = lazy(() => import('./pages/Contact').then(module => ({ default: module.Contact })));
const Login = lazy(() => import('./pages/Login').then(module => ({ default: module.Login })));
const BookingConfirmation = lazy(() => import('./pages/BookingConfirmation').then(module => ({ default: module.BookingConfirmation })));
const Terms = lazy(() => import('./pages/Terms').then(module => ({ default: module.Terms })));
const Privacy = lazy(() => import('./pages/Privacy').then(module => ({ default: module.Privacy })));
const Cancellation = lazy(() => import('./pages/Cancellation').then(module => ({ default: module.Cancellation })));
const Careers = lazy(() => import('./pages/Careers').then(module => ({ default: module.Careers })));
const InteractiveItinerary = lazy(() => import('./pages/InteractiveItinerary').then(module => ({ default: module.InteractiveItinerary })));
const BlogList = lazy(() => import('./pages/BlogList').then(module => ({ default: module.BlogList })));
const BlogPostDetail = lazy(() => import('./pages/BlogPostDetail').then(module => ({ default: module.BlogPostDetail })));
const DigitalCard = lazy(() => import('./pages/DigitalCard').then(module => ({ default: module.DigitalCard })));
const CityLandingPage = lazy(() => import('./pages/CityLandingPage').then(module => ({ default: module.CityLandingPage })));
const CustomTripPlanner = lazy(() => import('./pages/CustomTripPlanner').then(module => ({ default: module.CustomTripPlanner })));
const CorporateTravel = lazy(() => import('./pages/CorporateTravel').then(module => ({ default: module.CorporateTravel })));
const VendorAvailabilityResponse = lazy(() => import('./pages/VendorAvailabilityResponse').then(module => ({ default: module.VendorAvailabilityResponse })));
const HotelAvailabilityResponse = lazy(() => import('./pages/HotelAvailabilityResponse').then(module => ({ default: module.HotelAvailabilityResponse })));
const TripDetailsForm = lazy(() => import('./pages/TripDetailsForm').then(module => ({ default: module.TripDetailsForm })));





const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then(module => ({ default: module.AdminDashboard })));
const InboxApprovalsHub = lazy(() => import('./pages/admin/InboxApprovalsHub').then(module => ({ default: module.InboxApprovalsHub })));
const Inventory = lazy(() => import('./pages/admin/Inventory').then(module => ({ default: module.Inventory })));
const Analytics = lazy(() => import('./pages/admin/Analytics').then(module => ({ default: module.Analytics || module.default })));
const Reports = lazy(() => import('./pages/admin/Reports').then(module => ({ default: module.Reports })));
const Operations = lazy(() => import('./pages/admin/Operations').then(module => ({ default: module.Operations })));
const ItineraryBuilder = lazy(() => import('./pages/admin/ItineraryBuilder').then(module => ({ default: module.ItineraryBuilder })));
const StaffManagement = lazy(() => import('./pages/admin/StaffManagement').then(module => ({ default: module.StaffManagement })));
const TeamPerformance = lazy(() => import('./pages/admin/TeamPerformance').then(module => ({ default: module.TeamPerformance })));
const Bookings = lazy(() => import('./pages/admin/Bookings').then(module => ({ default: module.Bookings })));
const AdminLeads = lazy(() => import('./pages/admin/Leads').then(module => ({ default: module.Leads })));
const Marketing = lazy(() => import('./pages/admin/Marketing').then(module => ({ default: module.Marketing })));
const AdminCustomers = lazy(() => import('./pages/admin/Customers').then(module => ({ default: module.Customers })));
const AdminPackages = lazy(() => import('./pages/admin/Packages').then(module => ({ default: module.AdminPackages })));
const Vendors = lazy(() => import('./pages/admin/Vendors').then(module => ({ default: module.Vendors })));
const AdminAccounts = lazy(() => import('./pages/admin/Accounts').then(module => ({ default: module.Accounts })));
const AdminExpenses = lazy(() => import('./pages/admin/Expenses').then(module => ({ default: module.Expenses })));
const AdminProposals = lazy(() => import('./pages/admin/Proposals').then(module => ({ default: module.Proposals })));
const ProposalBuilder = lazy(() => import('./pages/admin/ProposalBuilder').then(module => ({ default: module.ProposalBuilder })));
const Masters = lazy(() => import('./pages/admin/Masters').then(module => ({ default: module.Masters })));
const AuditLogs = lazy(() => import('./pages/admin/AuditLogs').then(module => ({ default: module.AuditLogs })));
const ActivityLogs = lazy(() => import('./pages/admin/ActivityLogs').then(module => ({ default: module.ActivityLogs })));
const Productivity = lazy(() => import('./pages/admin/Productivity').then(module => ({ default: module.Productivity })));
const FinanceVerification = lazy(() => import('./pages/admin/FinanceVerification').then(module => ({ default: module.FinanceVerification })));
const InvoicesDashboard = lazy(() => import('./pages/admin/InvoicesDashboard').then(module => ({ default: module.InvoicesDashboard })));
const DocumentEditor = lazy(() => import('./pages/admin/DocumentEditor').then(module => ({ default: module.DocumentEditor })));
const AdminSettings = lazy(() => import('./pages/admin/Settings').then(module => ({ default: module.Settings })));
const TestimonialsManager = lazy(() => import('./pages/admin/TestimonialsManager').then(module => ({ default: module.TestimonialsManager })));
const MembershipManager = lazy(() => import('./pages/admin/MembershipManager').then(module => ({ default: module.MembershipManager })));
const CarRentalManager = lazy(() => import('./pages/admin/CarRentalManager').then(module => ({ default: module.CarRentalManager })));
const SupportInbox = lazy(() => import('./pages/admin/SupportInbox').then(module => ({ default: module.SupportInbox })));
const WhatsAppInbox = lazy(() => import('./pages/admin/WhatsAppInbox').then(module => ({ default: module.WhatsAppInbox })));
const PartnerManager = lazy(() => import('./pages/admin/PartnerManager').then(module => ({ default: module.PartnerManager })));
const CouponManager = lazy(() => import('./pages/admin/CouponManager').then(module => ({ default: module.CouponManager })));
const MarketingLogs = lazy(() => import('./pages/admin/MarketingLogs').then(module => ({ default: module.MarketingLogs })));
const TrendingDestinationsManager = lazy(() => import('./pages/admin/TrendingDestinationsManager').then(module => ({ default: module.TrendingDestinationsManager })));
const OfferBannersManager = lazy(() => import('./pages/admin/OfferBannersManager').then(module => ({ default: module.OfferBannersManager })));
const AdminKYCManager = lazy(() => import('./pages/admin/AdminKYCManager').then(module => ({ default: module.AdminKYCManager })));
const TrainingManager = lazy(() => import('./pages/admin/TrainingManager').then(module => ({ default: module.TrainingManager })));
const StaffTraining = lazy(() => import('./pages/admin/StaffTraining').then(module => ({ default: module.StaffTraining })));
const Attendance = lazy(() => import('./pages/admin/Attendance').then(module => ({ default: module.Attendance || module.default })));
const Incentives = lazy(() => import('./pages/admin/Incentives').then(module => ({ default: module.Incentives })));

// Partner Portal Pages
const PartnerLogin = lazy(() => import('./pages/partner/PartnerLogin').then(m => ({ default: m.PartnerLogin })));
const PartnerRegister = lazy(() => import('./pages/partner/PartnerRegister').then(m => ({ default: m.PartnerRegister })));
const PartnerDashboard = lazy(() => import('./pages/partner/PartnerDashboard').then(m => ({ default: m.PartnerDashboard })));
const PartnerLeads = lazy(() => import('./pages/partner/PartnerLeads').then(m => ({ default: m.PartnerLeads })));
const PartnerPackages = lazy(() => import('./pages/partner/PartnerPackages').then(m => ({ default: m.PartnerPackages })));
const PartnerSubmitLead = lazy(() => import('./pages/partner/PartnerSubmitLead').then(m => ({ default: m.PartnerSubmitLead })));
const PartnerEarnings = lazy(() => import('./pages/partner/PartnerEarnings').then(m => ({ default: m.PartnerEarnings })));
const PartnerProfile = lazy(() => import('./pages/partner/PartnerProfile').then(m => ({ default: m.PartnerProfile })));
const PartnerMilestones = lazy(() => import('./pages/partner/PartnerMilestones').then(m => ({ default: m.PartnerMilestones })));
const PartnerAgreement = lazy(() => import('./pages/partner/PartnerAgreement').then(m => ({ default: m.PartnerAgreement })));
const PartnerTraining = lazy(() => import('./pages/partner/PartnerTraining').then(m => ({ default: m.PartnerTraining })));

// Customer Portal Pages
const CustomerLogin = lazy(() => import('./pages/customer/CustomerLogin').then(m => ({ default: m.CustomerLogin })));
const CustomerRegister = lazy(() => import('./pages/customer/CustomerRegister').then(m => ({ default: m.CustomerRegister })));
const CustomerDashboard = lazy(() => import('./pages/customer/CustomerDashboard').then(m => ({ default: m.CustomerDashboard })));
const BookingDetail = lazy(() => import('./pages/customer/BookingDetail').then(m => ({ default: m.BookingDetail })));

// Loading Fallback
const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[60vh]">
    <div className="flex flex-col items-center gap-3">
      <div className="size-10 border-4 border-primary/30 border-t-primary rounded-full animate-spin"></div>
      <p className="text-slate-400 text-sm font-medium animate-pulse">Loading...</p>
    </div>
  </div>
);

const App: React.FC = () => {
  return (
    <AuthProvider>
      <PartnerAuthProvider>
        <CustomerAuthProvider>
          <SettingsProvider>
        <DataProvider>
          <ToastProvider />
          <ConfirmProvider />
          <BrowserRouter>
            <HashRedirectNormalizer />
            <Suspense fallback={<PageLoader />}>
              <Routes>
                {/* Public Routes using PublicLayout (Header/Footer) */}
                <Route path="/" element={<PublicLayout />}>
                  <Route index element={<Home />} />
                  <Route path="packages" element={<Packages />} />
                  <Route path="packages/:id" element={<PackageDetail />} />
                  <Route path="itinerary/:id" element={<InteractiveItinerary />} />
                  <Route path="tours" element={<Navigate to="/packages" replace />} />
                  <Route path="about" element={<About />} />
                  <Route path="contact" element={<Contact />} />
                  <Route path="booking-confirmation" element={<BookingConfirmation />} />
                  <Route path="terms" element={<Terms />} />
                  <Route path="privacy" element={<Privacy />} />
                  <Route path="cancellation" element={<Cancellation />} />
                  <Route path="careers" element={<Careers />} />
                  <Route path="blog" element={<BlogList />} />
                  <Route path="blog/:slug" element={<BlogPostDetail />} />
                  <Route path="travel-agency/:citySlug" element={<CityLandingPage />} />
                  <Route path="tours-from/:citySlug" element={<CityLandingPage />} />
                  <Route path="maharashtra-tours" element={<CityLandingPage />} />
                  <Route path="customize" element={<CustomTripPlanner />} />
                  <Route path="custom-trip" element={<Navigate to="/customize" replace />} />
                  <Route path="corporate" element={<CorporateTravel />} />
                </Route>

                <Route path="/login" element={<Login />} />

                {/* Digital Visiting Card & QR Code Routes */}
                <Route path="/rohit" element={<DigitalCard />} />
                <Route path="/card/rohit" element={<DigitalCard />} />
                <Route path="/manali" element={<DigitalCard />} />
                <Route path="/monali" element={<DigitalCard />} />
                <Route path="/card/manali" element={<DigitalCard />} />
                <Route path="/card/monali" element={<DigitalCard />} />
                <Route path="/card/:name" element={<DigitalCard />} />
                <Route path="/vcard" element={<DigitalCard />} />
                <Route path="/vcard/rohit" element={<DigitalCard />} />
                <Route path="/vcard/manali" element={<DigitalCard />} />
                <Route path="/vcard/monali" element={<DigitalCard />} />
                <Route path="/card" element={<DigitalCard />} />

                {/* Supplier Hotel Room Availability Verification Portal (Public) */}
                <Route path="/availability/:token" element={<VendorAvailabilityResponse />} />
                <Route path="/hotel-check/:token" element={<HotelAvailabilityResponse />} />
                {/* Customer Self-Service Trip Details Form (Public) */}
                <Route path="/trip-details/:token" element={<TripDetailsForm />} />
                <Route path="/trip-form/:token" element={<TripDetailsForm />} />

                {/* Admin Routes using AdminLayout (Sidebar/Topbar) */}
                <Route path="/admin" element={<AdminLayout />}>
                  <Route index element={<AdminDashboard />} />
                  <Route path="dashboard" element={<Navigate to="/admin" replace />} />
                  <Route path="inbox" element={<InboxApprovalsHub />} />
                  <Route path="approvals" element={<Navigate to="/admin/inbox" replace />} />
                  <Route path="analytics" element={<Analytics />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="data-extractor" element={<Reports />} />
                  <Route path="operations" element={<Operations />} />
                  <Route path="bookings" element={<Bookings />} />
                  <Route path="inventory" element={<Inventory />} />
                  <Route path="vendors" element={<Vendors />} />
                  <Route path="itineraries" element={<Navigate to="/admin/itinerary-builder" replace />} />
                  <Route path="itinerary-builder" element={<ItineraryBuilder />} />
                  <Route path="accounts" element={<AdminAccounts />} />
                  <Route path="expenses" element={<AdminExpenses />} />
                  <Route path="incentives" element={<Incentives />} />
                  <Route path="my-incentives" element={<Incentives defaultTab="my_incentives" />} />
                  <Route path="finance-verification" element={<FinanceVerification />} />
                  <Route path="proposals" element={<AdminProposals />} />
                  <Route path="proposals/:id" element={<ProposalBuilder />} />
                  <Route path="invoices" element={<InvoicesDashboard />} />
                  <Route path="invoices/new" element={<DocumentEditor />} />
                  <Route path="invoices/edit/:id" element={<DocumentEditor />} />

                  <Route path="customers" element={<AdminCustomers />} />
                  <Route path="website-customers" element={<AdminCustomers defaultView="portal" />} />
                  <Route path="leads" element={<AdminLeads />} />
                  <Route path="audit" element={<AuditLogs />} />
                  <Route path="activity" element={<ActivityLogs />} />
                  <Route path="productivity" element={<Productivity />} />
                  <Route path="attendance" element={<Attendance />} />
                  <Route path="staff" element={<StaffManagement />} />
                  <Route path="team-performance" element={<TeamPerformance />} />
                  <Route path="packages" element={<AdminPackages />} />
                  <Route path="masters" element={<Masters />} />
                  <Route path="settings" element={<AdminSettings />} />
                  <Route path="testimonials" element={<TestimonialsManager />} />
                  <Route path="memberships" element={<MembershipManager />} />
                  <Route path="car-rental" element={<CarRentalManager />} />
                  <Route path="support-inbox" element={<SupportInbox />} />
                  <Route path="whatsapp-inbox" element={<WhatsAppInbox />} />
                  <Route path="partners" element={<PartnerManager />} />
                  <Route path="kyc" element={<AdminKYCManager />} />
                  <Route path="coupons" element={<CouponManager />} />
                  <Route path="marketing" element={<Marketing />} />
                  <Route path="marketing-logs" element={<MarketingLogs />} />
                  <Route path="trending" element={<TrendingDestinationsManager />} />
                  <Route path="offer-banners" element={<OfferBannersManager />} />
                  <Route path="training" element={<TrainingManager />} />
                  <Route path="staff-training" element={<StaffTraining />} />
                  <Route path="*" element={<div className="p-10">Page Under Construction</div>} />
                </Route>

                {/* Partner Portal Routes */}
                <Route path="/partner/login" element={<PartnerLogin />} />
                <Route path="/partner/register" element={<PartnerRegister />} />
                <Route path="/partner" element={<PartnerLayout />}>
                  <Route index element={<Navigate to="/partner/dashboard" replace />} />
                  <Route path="dashboard" element={<PartnerDashboard />} />
                  <Route path="packages" element={<PartnerPackages />} />
                  <Route path="leads" element={<PartnerLeads />} />
                  <Route path="leads/new" element={<PartnerSubmitLead />} />
                  <Route path="earnings" element={<PartnerEarnings />} />
                  <Route path="profile" element={<PartnerProfile />} />
                  <Route path="milestones" element={<PartnerMilestones />} />
                  <Route path="agreement" element={<PartnerAgreement />} />
                  <Route path="training" element={<PartnerTraining />} />
                </Route>

                {/* Customer Portal Routes */}
                <Route path="/customer/login" element={<CustomerLogin />} />
                <Route path="/customer/register" element={<CustomerRegister />} />
                <Route path="/my-account" element={
                  <CustomerGuard>
                    <CustomerDashboard />
                  </CustomerGuard>
                } />
                <Route path="/my-account/booking/:id" element={
                  <CustomerGuard>
                    <BookingDetail />
                  </CustomerGuard>
                } />

                {/* Fallback for unknown routes */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </DataProvider>
        </SettingsProvider>
        </CustomerAuthProvider>
      </PartnerAuthProvider>
    </AuthProvider>
  );
};

export default App;
