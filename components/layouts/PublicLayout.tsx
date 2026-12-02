import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { PillNav, PillNavItem } from '../ui/PillNav';
import { UrgencyNotification } from '../ui/UrgencyNotification';
import { COMPANY_EMAIL, COMPANY_PHONE, COMPANY_PHONE_DISPLAY, COMPANY_ADDRESS } from '../../src/lib/constants';
import { WhatsAppModal } from '../booking/WhatsAppModal';
import { SuggestPopup, isDismissed, isSnoozed, dismissSuggestion, snoozeSuggestion } from '../ui/SuggestPopup';
import { PaymentLogos } from '../ui/PaymentLogos';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import { usePartnerAuth } from '../../context/PartnerAuthContext';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { PublicChatbot } from '../ui/PublicChatbot';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { toast } from 'sonner';

export const PublicLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const isItineraryPage = location.pathname.startsWith('/itinerary/');
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);
  const { isAuthenticated: isCustomerAuthenticated } = useCustomerAuth();
  const { isAuthenticated: isPartnerAuthenticated } = usePartnerAuth();
  const { isAuthenticated: isStaffAuthenticated } = useAuth();
  const { packages, masterLocations, trendingDestinations } = useData();

  // Smart popup state
  const [showExitIntent, setShowExitIntent] = useState(false);
  const [showIdleNudge, setShowIdleNudge] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Seasonal offer — months 5 – 9 (Jun–Sep) = monsoon, rest = general
  const currentMonth = new Date().getMonth();
  const isMonsoon = currentMonth >= 5 && currentMonth <= 9;
  const seasonalId = isMonsoon ? 'seasonal-monsoon-offer' : 'seasonal-winter-offer';
  const seasonalTitle = isMonsoon ? 'Monsoon Magic Deals!' : 'Peak Season Packages!';
  const seasonalDesc = isMonsoon ? 'Get up to 25% off on select hill station and waterfall packages this monsoon.' : 'Rajasthan, Kerala & Goa packages with exclusive winter pricing. Limited seats!';

  // Partner Affiliate Tracking (HashRouter compatible)
  useEffect(() => {
    const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const params = new URLSearchParams(location.search || hashQuery);
    const partnerRef = params.get('ref');
    if (partnerRef) {
      sessionStorage.setItem('shravya_partner_ref', partnerRef);
      sessionStorage.setItem('shrawello_partner_ref', partnerRef);
      localStorage.setItem('shravya_ref_partner', partnerRef);
      localStorage.setItem('shravya_ref_partner_time', String(Date.now()));
      
      const expiry = new Date();
      expiry.setTime(expiry.getTime() + (30 * 24 * 60 * 60 * 1000)); // 30 days
      document.cookie = `shravya_ref_partner=${partnerRef}; expires=${expiry.toUTCString()}; path=/; SameSite=Lax`;
      
      console.log(`[Affiliate] Partner linked (30 days persistence): ${partnerRef}`);
    }
  }, [location.search, location.pathname]);

  // Exit-intent detector (desktop: mouse leaves viewport top; suppressed on personal itinerary proposals)
  useEffect(() => {
    if (isItineraryPage) return;
    const EI_ID = 'exit-intent-quote';
    if (isDismissed(EI_ID) || isSnoozed(EI_ID)) return;
    let triggered = false;
    const handleMouseLeave = (e: MouseEvent) => {
      if (triggered) return;
      if (e.clientY > 50) return; // only triggers when cursor moves to top bar area
      triggered = true;
      setShowExitIntent(true);
    };
    document.addEventListener('mouseleave', handleMouseLeave);
    return () => document.removeEventListener('mouseleave', handleMouseLeave);
  }, [location.pathname, isItineraryPage]);

  // Idle nudge: after 45s of no interaction, fire once per page (suppressed on personal itinerary proposals)
  useEffect(() => {
    if (isItineraryPage) return;
    const IDLE_ID = 'idle-nudge';
    if (isDismissed(IDLE_ID) || isSnoozed(IDLE_ID)) return;
    const resetTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => setShowIdleNudge(true), 45_000);
    };
    const events = ['mousemove', 'keydown', 'scroll', 'click', 'touchstart'];
    events.forEach(e => document.addEventListener(e, resetTimer));
    resetTimer();
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      events.forEach(e => document.removeEventListener(e, resetTimer));
    };
  }, [isItineraryPage]);

  const navItems: PillNavItem[] = [
    { label: 'Home', href: '/' },
    { label: 'Destinations', href: '/packages' },
    { label: 'Blogs', href: '/blog' },
    { label: 'About', href: '/about' },
    { label: 'Contact', href: '/contact' },
    {
      label: 'Portals',
      children: [
        { 
          label: isCustomerAuthenticated ? 'My Account' : 'Customer Login', 
          href: isCustomerAuthenticated ? '/my-account' : '/customer/login',
          icon: 'account_circle',
          badge: isCustomerAuthenticated ? 'Active' : undefined 
        },
        { 
          label: isPartnerAuthenticated ? 'Associate Dashboard' : 'Associate Portal', 
          href: isPartnerAuthenticated ? '/partner/dashboard' : '/partner/login',
          icon: 'handshake',
          badge: isPartnerAuthenticated ? 'Active' : undefined
        },
        { 
          label: isStaffAuthenticated ? 'Admin Panel' : 'Staff Portal', 
          href: isStaffAuthenticated ? '/admin' : '/login',
          icon: 'badge',
          badge: isStaffAuthenticated ? 'Active' : undefined
        },
      ],
    },
  ];

  const handlePlaceholder = (e: React.MouseEvent, label: string) => {
    e.preventDefault();
    toast.info(`${label} page is coming soon!`);
  };

  const handleSocialClick = (platform: string) => {
    toast.info(`${platform.charAt(0).toUpperCase() + platform.slice(1)} community page coming soon!`);
  };

  return (
    <div className="flex flex-col min-h-screen font-sans bg-background-light dark:bg-slate-950 selection:bg-primary/30 text-slate-900 dark:text-slate-100">
      {!isItineraryPage && (
        <ErrorBoundary fallbackTitle="Notification error">
          <UrgencyNotification />
        </ErrorBoundary>
      )}

      <ErrorBoundary fallbackTitle="Modal error">
        <WhatsAppModal isOpen={isWhatsAppOpen} onClose={() => setIsWhatsAppOpen(false)} />
      </ErrorBoundary>

      {/* Floating Navigation */}
      <div className="fixed top-3 sm:top-6 inset-x-0 z-50 flex justify-center px-3 sm:px-4 pointer-events-none">
        <div className="pointer-events-auto w-full flex justify-center">
          <PillNav
            logo={<img src="/logo.png" alt="SHRAWELLO Travel Hub Logo" className="h-[24px] w-auto object-contain" />}
            logoAlt="SHRAWELLO Travel Hub"
            items={navItems}
            activeHref={location.pathname}
            packages={packages}
            masterLocations={masterLocations}
            trendingDestinations={trendingDestinations}
            isCustomerAuthenticated={isCustomerAuthenticated}
            isPartnerAuthenticated={isPartnerAuthenticated}
            isStaffAuthenticated={isStaffAuthenticated}
          />
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-grow">
        <ErrorBoundary fallbackTitle="Page failed to load">
          <Outlet />
        </ErrorBoundary>
      </main>

      {/* ── Exit-Intent Popup ── */}
      {!isItineraryPage && showExitIntent && (
        <SuggestPopup
          id="exit-intent-quote"
          variant="modal"
          icon="travel_explore"
          color="indigo"
          title="Wait! Get a free custom quote before you go"
          description="Tell us your dream destination and travel dates. Our expert will craft a personalised itinerary — completely free, no obligation."
          primaryAction={{
            label: 'Get My Free Quote',
            icon: 'description',
            onClick: () => { setShowExitIntent(false); navigate('/contact'); }
          }}
          secondaryAction={{
            label: 'Continue browsing',
            onClick: () => setShowExitIntent(false)
          }}
          snoozeMinutes={30}
          onDismiss={() => setShowExitIntent(false)}
        />
      )}

      {/* ── Idle-Time Nudge Float ── */}
      {!isItineraryPage && showIdleNudge && (
        <SuggestPopup
          id="idle-nudge"
          variant="float"
          icon="explore"
          color="blue"
          title="Not sure where to start?"
          description="Browse our most-loved packages or chat with a travel expert for free."
          primaryAction={{
            label: 'Browse Packages',
            icon: 'map',
            onClick: () => { setShowIdleNudge(false); navigate('/packages'); }
          }}
          secondaryAction={{
            label: 'Chat with us',
            onClick: () => { setShowIdleNudge(false); setIsWhatsAppOpen(true); }
          }}
          snoozeMinutes={60}
          autoDismissMs={30_000}
          onDismiss={() => setShowIdleNudge(false)}
        />
      )}

      {/* ── Seasonal Offer Float (bottom-right above WhatsApp) ── */}
      {!isItineraryPage && !isDismissed(seasonalId) && !isSnoozed(seasonalId) && (
        <div className="fixed bottom-24 right-6 z-[90]">
          <SuggestPopup
            id={seasonalId}
            variant="float"
            icon="local_offer"
            color="rose"
            title={seasonalTitle}
            description={seasonalDesc}
            primaryAction={{
              label: 'View Deals',
              icon: 'arrow_forward',
              onClick: () => navigate('/packages')
            }}
            snoozeMinutes={60 * 24 * 3} // 3 days
            autoDismissMs={20_000}
          />
        </div>
      )}
      {/* Footer */}
      <footer className="bg-white dark:bg-slate-900 pt-20 border-t border-slate-100 dark:border-slate-800">
        <div className="container mx-auto px-6 lg:px-10 pb-12">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-16">
            <div className="col-span-1 md:col-span-1">
              <Link to="/" className="flex items-center gap-2 mb-6 group">
                <img src="/logo.png" alt="SHRAWELLO Travel Hub Logo" className="h-10 w-auto object-contain transition-transform duration-500 group-hover:scale-105" />
                <span className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter">SHRAWELLO Travel Hub and Events LLP</span>
              </Link>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed mb-8 text-sm">
                Your journey begins with a single click. Trusted by 4,500+ travelers for safe, comfortable, and unforgettable journeys.
              </p>
              <div className="flex gap-3">
                {['facebook', 'instagram', 'twitter'].map(social => (
                  <button
                    key={social}
                    onClick={() => handleSocialClick(social)}
                    className="size-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-primary hover:text-white dark:hover:bg-primary dark:hover:text-white transition-all transform hover:scale-110"
                  >
                    <span className="material-symbols-outlined text-[18px]">public</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h4 className="font-bold text-slate-900 dark:text-white mb-6 uppercase text-xs tracking-[0.2em]">Company & Explore</h4>
              <ul className="space-y-3 text-sm text-slate-500 dark:text-slate-400 font-medium">
                <li><Link to="/packages?category=domestic" className="hover:text-primary transition-colors">Domestic Tours</Link></li>
                <li><Link to="/packages?category=international" className="hover:text-primary transition-colors">International Tours</Link></li>
                <li><Link to="/packages?category=honeymoon" className="hover:text-primary transition-colors">Honeymoon Packages</Link></li>
                <li><Link to="/customize" className="hover:text-primary transition-colors">Custom Trip Planner</Link></li>
                <li><Link to="/corporate" className="hover:text-primary transition-colors">Corporate & MICE</Link></li>
                <li><Link to="/about" className="hover:text-primary transition-colors">About Us</Link></li>
                <li><Link to="/blog" className="hover:text-primary transition-colors">Travel Guides & Blogs</Link></li>
                <li><Link to="/careers" className="hover:text-primary transition-colors">Careers</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="font-bold text-slate-900 dark:text-white mb-6 uppercase text-xs tracking-[0.2em]">Support</h4>
              <ul className="space-y-3 text-sm text-slate-500 dark:text-slate-400 font-medium">
                <li><Link to="/contact" className="hover:text-primary transition-colors">Help Center</Link></li>
                <li><Link to="/terms" className="hover:text-primary transition-colors">Terms of Service</Link></li>
                <li><Link to="/privacy" className="hover:text-primary transition-colors">Privacy Policy</Link></li>
                <li><Link to="/cancellation" className="hover:text-primary transition-colors">Cancellation Policy</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="font-bold text-slate-900 dark:text-white mb-6 uppercase text-xs tracking-[0.2em]">Contact</h4>
              <div className="space-y-4 text-slate-500 dark:text-slate-400 text-sm font-medium">
                <a href={`mailto:${COMPANY_EMAIL}`} className="flex items-center gap-3 hover:text-primary transition-colors"><span className="material-symbols-outlined text-primary text-[20px]">mail</span> {COMPANY_EMAIL}</a>
                {/* Clicking phone number also opens WhatsApp Modal for better lead capture? Or just calls? Keeping as call for now as standard behavior */}
                <a href={`tel:${COMPANY_PHONE}`} className="flex items-center gap-3 hover:text-primary transition-colors"><span className="material-symbols-outlined text-primary text-[20px]">call</span> {COMPANY_PHONE_DISPLAY}</a>
                <p className="flex items-center gap-3"><span className="material-symbols-outlined text-primary text-[20px]">location_on</span> {COMPANY_ADDRESS}</p>
              </div>
            </div>
          </div>
          {/* Maharashtra City Hubs Link Grid for Statewide SEO Authority */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-8 pb-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <h4 className="font-bold text-slate-900 dark:text-white uppercase text-xs tracking-[0.2em] flex items-center gap-1.5">
                <span className="material-symbols-outlined text-primary text-[16px]">location_city</span>
                Maharashtra Departure Hubs & Travel Offices
              </h4>
              <span className="text-xs text-slate-400">100+ Commercial Cabs & Custom Tour Packages Statewide</span>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Link to="/travel-agency/pune" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Pune (HQ)</Link>
              <Link to="/travel-agency/mumbai" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Mumbai</Link>
              <Link to="/travel-agency/kolhapur" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Kolhapur</Link>
              <Link to="/travel-agency/nagpur" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Nagpur</Link>
              <Link to="/travel-agency/nashik" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Nashik</Link>
              <Link to="/travel-agency/chhatrapati-sambhaji-nagar" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Chhatrapati Sambhaji Nagar</Link>
              <Link to="/travel-agency/thane" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Thane</Link>
              <Link to="/travel-agency/navi-mumbai" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Navi Mumbai</Link>
              <Link to="/travel-agency/solapur" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Solapur</Link>
              <Link to="/travel-agency/amravati" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Amravati</Link>
              <Link to="/travel-agency/nanded" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Nanded</Link>
              <Link to="/travel-agency/ratnagiri-sindhudurg" className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-primary hover:text-white transition-all font-medium">Ratnagiri & Sindhudurg</Link>
            </div>
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-8 pb-6">
            <PaymentLogos />
          </div>
          <div className="border-t border-slate-100 dark:border-slate-800 pt-8 flex flex-col md:flex-row justify-between items-center gap-4 text-xs font-medium text-slate-400">
            <p>© {new Date().getFullYear()} SHRAWELLO Travel Hub and Events LLP. All rights reserved.</p>
            <div className="flex gap-6">
              <Link to={isCustomerAuthenticated ? '/my-account' : '/customer/login'} className="hover:text-slate-900 dark:hover:text-white transition-colors">
                {isCustomerAuthenticated ? 'My Account' : 'Customer Login'}
              </Link>
              <Link to={isPartnerAuthenticated ? '/partner/dashboard' : '/partner/login'} className="hover:text-slate-900 dark:hover:text-white transition-colors">
                {isPartnerAuthenticated ? 'Associate Dashboard' : 'Associate Portal'}
              </Link>
              <Link to={isStaffAuthenticated ? '/admin' : '/login'} className="hover:text-slate-900 dark:hover:text-white transition-colors">
                {isStaffAuthenticated ? 'Admin Panel' : 'Staff Portal'}
              </Link>
              <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="hover:text-slate-900 dark:hover:text-white transition-colors">Sitemap</a>
            </div>
          </div>
        </div>
      </footer>
      {!isItineraryPage && (
        <ErrorBoundary fallbackTitle="Chatbot error">
          <PublicChatbot />
        </ErrorBoundary>
      )}
    </div>
  );
};