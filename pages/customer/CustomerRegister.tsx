import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useCustomerAuth } from '../../context/CustomerAuthContext';

type Step = 1 | 2;

export const CustomerRegister: React.FC = () => {
  const { register, login } = useCustomerAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const fromState = (location.state as any)?.from;
  const rawFrom = fromState?.pathname ? `${fromState.pathname}${fromState.search || ''}` : '/my-account';
  const redirectTarget =
    rawFrom && !rawFrom.startsWith('/customer/login') && !rawFrom.startsWith('/customer/register')
      ? rawFrom
      : '/my-account';

  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState({
    name: '', email: '', phone: '', whatsapp: '', password: '', confirmPassword: '',
  });
  const [referralCode, setReferralCode] = useState(() => (searchParams.get('ref') || '').trim().toUpperCase());
  const step2HeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (step === 2) {
      step2HeadingRef.current?.focus();
    }
  }, [step]);
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setForm(prev => {
      const updated = { ...prev, [name]: value };
      if (name === 'phone' && sameAsPhone) updated.whatsapp = value;
      return updated;
    });
  };

  const validateStep1 = () => {
    if (!form.name.trim()) { setError('Please enter your full name.'); return false; }
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) { setError('Please enter a valid email.'); return false; }
    const phoneDigits = form.phone.replace(/\D/g, '');
    if (phoneDigits.length < 10) { setError('Please enter a valid 10-digit phone number.'); return false; }
    return true;
  };

  const handleStep1 = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (validateStep1()) setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    if (form.password !== form.confirmPassword) { setError('Passwords do not match.'); return; }
    setLoading(true);
    try {
      await register({
        name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(),
        whatsapp: (sameAsPhone ? form.phone : form.whatsapp).trim(),
        password: form.password,
        ...(referralCode.trim() ? { referralCode: referralCode.trim().toUpperCase() } : {}),
      });
      // Auto-login after registration
      try {
        await login(form.email.trim(), form.password);
        navigate(redirectTarget, { replace: true });
      } catch {
        setSuccess(true);
      }
    } catch (err: any) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const fieldInputClass =
    'w-full h-12 pl-11 pr-4 rounded-xl text-xs sm:text-sm bg-[#FDFBF7] border border-[#EDE8DF] text-slate-800 outline-none transition-all focus:bg-white focus:border-[#C9732A] focus:ring-2 focus:ring-[#C9732A]/10';

  if (success) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#FDFBF7] text-slate-800 font-sans">
        <div className="w-full max-w-md bg-white rounded-3xl p-8 border border-[#EDE8DF] shadow-sm text-center">
          <div className="inline-flex items-center justify-center size-16 rounded-2xl mb-5 bg-emerald-50 text-[#2D6A4F] border border-emerald-200">
            <span className="material-symbols-outlined text-[36px]" aria-hidden="true">check_circle</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-black text-slate-900 mb-2 tracking-tight">
            Account Created!
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mb-7 leading-relaxed">
            Welcome to Shrawello Travel Hub. Your account is ready—sign in below to manage itineraries and your family travel vault.
          </p>
          <Link
            to="/customer/login"
            state={location.state}
            className="inline-flex items-center justify-center gap-2 w-full h-12 bg-gradient-to-r from-[#C9732A] to-[#E8935B] hover:opacity-95 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A] focus-visible:ring-offset-2"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">login</span>
            <span>Sign In Now</span>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#FDFBF7] text-slate-800 font-sans">

      {/* ── Left Luxury Visual Showcase (Desktop) ── */}
      <div
        className="hidden lg:flex lg:w-[48%] relative overflow-hidden flex-col justify-between p-12 xl:p-16"
        style={{
          backgroundImage: `url('https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?w=1200&q=85&auto=format&fit=crop')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <div className="absolute inset-0 bg-gradient-to-tr from-slate-950/90 via-slate-900/60 to-black/30" />

        {/* Brand Top Bar */}
        <div className="relative z-10 flex items-center gap-3">
          <Link
            to="/"
            className="flex items-center gap-2 bg-white/95 px-4 py-2 rounded-2xl shadow-lg backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A]"
          >
            <span className="font-display font-black text-xl tracking-tight text-[#2D6A4F]">Shrawello</span>
            <span className="text-[10px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full bg-[#C9732A]/10 text-[#C9732A]">
              Travel Hub
            </span>
          </Link>
        </div>

        {/* Showcase Copy & Feature List */}
        <div className="relative z-10 max-w-md space-y-6">
          <div className="inline-flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/20 rounded-full px-4 py-1.5 text-white">
            <span className="material-symbols-outlined text-[16px] text-amber-400" aria-hidden="true">travel_explore</span>
            <span className="text-[11px] font-bold tracking-wider uppercase">Join 3,500+ Travelers</span>
          </div>

          <h2 className="text-4xl xl:text-5xl font-display font-black text-white leading-tight drop-shadow-lg">
            Your Next<br />
            <span className="text-amber-300">Adventure</span><br />
            Awaits You.
          </h2>

          <p className="text-white/80 text-sm font-normal leading-relaxed">
            Create your free traveler profile to organize family passports, save dream destinations, and receive VIP loyalty rewards.
          </p>

          <div className="space-y-3 pt-4 border-t border-white/15">
            {[
              { icon: 'confirmation_number', text: 'Track bookings, invoices & live trip timelines' },
              { icon: 'folder_shared', text: 'Private encrypted vault for family travel docs' },
              { icon: 'stars', text: 'Earn loyalty points & referral credits automatically' },
            ].map(item => (
              <div key={item.icon} className="flex items-center gap-3">
                <div className="size-8 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[16px] text-amber-300" aria-hidden="true">{item.icon}</span>
                </div>
                <span className="text-white/85 text-xs sm:text-sm font-medium">{item.text}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Footer quote */}
        <div className="relative z-10 text-[11px] text-white/50">
          © {new Date().getFullYear()} Shrawello Travel Hub. All rights reserved.
        </div>
      </div>

      {/* ── Right Panel: Registration Card ── */}
      <main className="flex-1 flex flex-col justify-center items-center px-6 sm:px-12 lg:px-16 py-10 sm:py-12 relative overflow-hidden">
        {/* Subtle Ambient Orbs */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-br from-[#C9732A]/10 to-transparent rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-gradient-to-tr from-[#2D6A4F]/10 to-transparent rounded-full blur-3xl pointer-events-none" />

        {/* Mobile Header */}
        <div className="lg:hidden mb-6 text-center relative z-10">
          <Link to="/" className="inline-flex items-center gap-2 mb-1.5">
            <span className="font-display font-black text-2xl tracking-tight text-[#2D6A4F]">Shrawello</span>
            <span className="text-[10px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full bg-[#C9732A]/10 text-[#C9732A]">
              Travel Hub
            </span>
          </Link>
          <p className="text-xs text-slate-500">Create your private traveler lounge account</p>
        </div>

        <div className="w-full max-w-md relative z-10">
          {/* Header */}
          <div className="mb-6">
            <span className="text-[11px] font-black uppercase tracking-wider text-[#C9732A] bg-[#C9732A]/10 px-3 py-1 rounded-full inline-block mb-3">
              New Traveler Sign Up
            </span>
            <h1 className="text-3xl font-display font-black text-slate-900 tracking-tight">
              Create Account<span className="text-[#C9732A]">.</span>
            </h1>
            <p className="text-slate-500 text-xs sm:text-sm mt-1">
              Set up your profile in two quick steps to access curated holidays.
            </p>
          </div>

          {/* Error Banner */}
          {error && (
            <div role="alert" className="flex items-center gap-3 mb-5 p-4 rounded-2xl text-xs bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Double-Bezel Tactile Form Card */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#EDE8DF] shadow-sm">
            {/* Step Indicator */}
            <div className="flex items-center gap-2.5 mb-6 pb-4 border-b border-[#F4EFE7]">
              {([1, 2] as const).map(s => (
                <React.Fragment key={s}>
                  <div className="flex items-center gap-2">
                    <div
                      className={`size-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                        step >= s
                          ? 'bg-[#C9732A] text-white shadow-xs'
                          : 'bg-[#F4EFE7] text-slate-500'
                      }`}
                    >
                      {step > s ? (
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">check</span>
                      ) : (
                        s
                      )}
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        step >= s ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {s === 1 ? 'Your Info' : 'Security'}
                    </span>
                  </div>
                  {s < 2 && (
                    <div
                      className={`flex-1 h-0.5 rounded-full transition-colors ${
                        step > s ? 'bg-[#C9732A]' : 'bg-[#EDE8DF]'
                      }`}
                    />
                  )}
                </React.Fragment>
              ))}
            </div>

            {/* ── STEP 1 ── */}
            {step === 1 && (
              <form onSubmit={handleStep1} className="space-y-4">
                {/* Full Name */}
                <div>
                  <label htmlFor="cust-reg-name" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Full Name *
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                      person
                    </span>
                    <input
                      id="cust-reg-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      enterKeyHint="next"
                      required
                      autoFocus
                      value={form.name}
                      onChange={handleChange}
                      placeholder="Rahul Sharma"
                      className={fieldInputClass}
                    />
                  </div>
                </div>

                {/* Email */}
                <div>
                  <label htmlFor="cust-reg-email" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Email Address *
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                      mail
                    </span>
                    <input
                      id="cust-reg-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      required
                      value={form.email}
                      onChange={handleChange}
                      placeholder="name@example.com"
                      className={fieldInputClass}
                    />
                  </div>
                </div>

                {/* Phone */}
                <div>
                  <label htmlFor="cust-reg-phone" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Phone Number *
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                      call
                    </span>
                    <input
                      id="cust-reg-phone"
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      enterKeyHint="next"
                      required
                      value={form.phone}
                      onChange={handleChange}
                      placeholder="+91 9XXXXXXXXX"
                      className={fieldInputClass}
                    />
                  </div>
                </div>

                {/* WhatsApp */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="cust-reg-whatsapp" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      WhatsApp Number
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <div className="relative inline-flex items-center">
                        <input
                          type="checkbox"
                          checked={sameAsPhone}
                          onChange={() => {
                            const next = !sameAsPhone;
                            setSameAsPhone(next);
                            if (next) setForm(prev => ({ ...prev, whatsapp: prev.phone }));
                          }}
                          aria-label="WhatsApp number same as phone"
                          className="visually-hidden-input peer"
                        />
                        <div
                          className={`w-9 h-5 rounded-full transition-colors relative peer-focus-visible:ring-2 peer-focus-visible:ring-[#C9732A] peer-focus-visible:ring-offset-2 ${
                            sameAsPhone ? 'bg-[#C9732A]' : 'bg-slate-200'
                          }`}
                        >
                          <div
                            className={`absolute top-0.5 size-4 rounded-full bg-white shadow-xs transition-transform ${
                              sameAsPhone ? 'translate-x-4' : 'translate-x-0.5'
                            }`}
                          />
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">Same as phone</span>
                    </label>
                  </div>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                      chat
                    </span>
                    <input
                      id="cust-reg-whatsapp"
                      name="whatsapp"
                      type="tel"
                      autoComplete="tel"
                      enterKeyHint="done"
                      value={sameAsPhone ? form.phone : form.whatsapp}
                      onChange={handleChange}
                      disabled={sameAsPhone}
                      placeholder="+91 9XXXXXXXXX"
                      className={`${fieldInputClass} ${
                        sameAsPhone ? 'opacity-60 cursor-not-allowed' : ''
                      }`}
                    />
                  </div>
                </div>

                {/* Continue Button */}
                <button
                  type="submit"
                  className="w-full h-12 bg-gradient-to-r from-[#C9732A] to-[#E8935B] hover:opacity-95 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 mt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A] focus-visible:ring-offset-2"
                >
                  <span>Continue</span>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_forward</span>
                </button>
              </form>
            )}

            {/* ── STEP 2 ── */}
            {step === 2 && (
              <form onSubmit={handleSubmit} className="space-y-4">
                <h2
                  ref={step2HeadingRef}
                  tabIndex={-1}
                  className="text-xs font-bold uppercase tracking-wider text-[#C9732A] outline-none"
                >
                  Step 2 of 2: Set Your Password &amp; Referral
                </h2>

                {/* Summary Card */}
                <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
                  <div className="size-10 rounded-xl bg-[#C9732A] text-white flex items-center justify-center font-bold text-sm shrink-0">
                    {form.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-xs sm:text-sm text-slate-900 truncate">{form.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{form.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs font-bold text-[#C9732A] hover:underline px-2 py-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A]"
                  >
                    Edit
                  </button>
                </div>

                {/* Password */}
                <div>
                  <label htmlFor="cust-reg-password" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Create Password *
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                      lock
                    </span>
                    <input
                      id="cust-reg-password"
                      name="password"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      enterKeyHint="next"
                      required
                      autoFocus
                      value={form.password}
                      onChange={handleChange}
                      placeholder="Min. 6 characters"
                      className={`${fieldInputClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass(!showPass)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A]"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        {showPass ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Confirm Password */}
                <div>
                  <label htmlFor="cust-reg-confirm-password" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Confirm Password *
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                      lock_clock
                    </span>
                    <input
                      id="cust-reg-confirm-password"
                      name="confirmPassword"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      enterKeyHint="done"
                      required
                      value={form.confirmPassword}
                      onChange={handleChange}
                      placeholder="Repeat password"
                      className={`${fieldInputClass} ${
                        form.confirmPassword && form.confirmPassword !== form.password
                          ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/10'
                          : ''
                      }`}
                    />
                  </div>
                  {form.confirmPassword && form.confirmPassword !== form.password && (
                    <p className="text-[11px] font-semibold text-rose-600 mt-1.5">Passwords do not match</p>
                  )}
                </div>

                {/* Password Strength Meter */}
                {form.password.length > 0 && (
                  <div>
                    <div className="flex gap-1 mb-1">
                      {[1, 2, 3, 4].map(i => (
                        <div
                          key={i}
                          className={`h-1 flex-1 rounded-full transition-colors ${
                            form.password.length >= i * 2
                              ? i <= 1
                                ? 'bg-rose-500'
                                : i <= 2
                                ? 'bg-amber-500'
                                : i <= 3
                                ? 'bg-emerald-500'
                                : 'bg-[#2D6A4F]'
                              : 'bg-[#EDE8DF]'
                          }`}
                        />
                      ))}
                    </div>
                    <p className={`text-[11px] font-semibold ${form.password.length < 6 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {form.password.length < 6
                        ? 'Too short (min 6 chars)'
                        : form.password.length < 8
                        ? 'Fair'
                        : form.password.length < 10
                        ? 'Good'
                        : 'Strong'}
                    </p>
                  </div>
                )}

                {/* Optional Referral Code */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="cust-reg-referral" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Referral Code (Optional)
                    </label>
                    {searchParams.get('ref') && referralCode && (
                      <span className="text-[11px] font-bold text-emerald-700">Invite code applied!</span>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                      card_giftcard
                    </span>
                    <input
                      id="cust-reg-referral"
                      name="referralCode"
                      type="text"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      value={referralCode}
                      onChange={e => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="e.g. REF-13083A"
                      className={fieldInputClass}
                    />
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setStep(1);
                    }}
                    className="h-12 px-4 rounded-xl bg-[#FDFBF7] hover:bg-[#F5EFE6] border border-[#EDE8DF] text-slate-700 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A]"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span>
                    <span>Back</span>
                  </button>
                  <button
                    id="customer-register-submit"
                    type="submit"
                    disabled={loading}
                    className="flex-1 h-12 bg-gradient-to-r from-[#C9732A] to-[#E8935B] hover:opacity-95 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A] focus-visible:ring-offset-2"
                  >
                    {loading ? (
                      <>
                        <span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Creating…</span>
                      </>
                    ) : (
                      <>
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">how_to_reg</span>
                        <span>Create Account</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* Divider */}
            <div className="flex items-center gap-3 my-6">
              <div className="flex-1 h-px bg-[#EDE8DF]" />
              <span className="text-[11px] font-medium text-slate-400">Already registered?</span>
              <div className="flex-1 h-px bg-[#EDE8DF]" />
            </div>

            {/* Sign In Link Button */}
            <Link
              to="/customer/login"
              state={location.state}
              className="w-full h-11 bg-[#FDFBF7] hover:bg-[#F5EFE6] text-slate-800 border border-[#EDE8DF] font-bold rounded-xl text-xs sm:text-sm transition-all flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9732A]"
            >
              <span>Sign In to Travel Hub</span>
            </Link>
          </div>

          <p className="text-center text-[11px] text-slate-400 mt-5">
            By registering, you agree to our{' '}
            <Link to="/terms" className="text-[#C9732A] font-semibold hover:underline">Terms</Link> and{' '}
            <Link to="/privacy" className="text-[#C9732A] font-semibold hover:underline">Privacy Policy</Link>.
          </p>
        </div>
      </main>
    </div>
  );
};
