import React, { useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import { PortalDialog } from '../../components/customer/PortalDialog';
import { API_BASE } from '../../components/customer/customerPortalTypes';

export const CustomerLogin: React.FC = () => {
  const { login, isAuthenticated, isLoading } = useCustomerAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromState = (location.state as any)?.from;
  const rawFrom = fromState?.pathname ? `${fromState.pathname}${fromState.search || ''}` : '/my-account';
  const from = rawFrom && !rawFrom.startsWith('/customer/login') && !rawFrom.startsWith('/customer/register')
    ? rawFrom
    : '/my-account';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);

  // Live 3-step OTP Forgot Password state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [fpStep, setFpStep] = useState<'email' | 'otp' | 'reset'>('email');
  const [fpEmail, setFpEmail] = useState('');
  const [fpOtp, setFpOtp] = useState('');
  const [fpResetToken, setFpResetToken] = useState('');
  const [fpNewPassword, setFpNewPassword] = useState('');
  const [fpConfirmPassword, setFpConfirmPassword] = useState('');
  const [fpShowPassword, setFpShowPassword] = useState(false);
  const [fpLoading, setFpLoading] = useState(false);
  const [fpError, setFpError] = useState('');
  const fpHeadingRef = useRef<HTMLHeadingElement>(null);

  const openForgotModal = () => {
    setError('');
    setInfoMsg('');
    setFpError('');
    setFpEmail(email.trim());
    setFpOtp('');
    setFpResetToken('');
    setFpNewPassword('');
    setFpConfirmPassword('');
    setFpStep('email');
    setShowForgotModal(true);
  };

  const focusStepHeading = () => {
    setTimeout(() => fpHeadingRef.current?.focus(), 20);
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFpError('');
    const targetEmail = fpEmail.trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setFpError('Please enter a valid registered email address.');
      return;
    }
    setFpLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/customer/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not send reset code.');
      toast.success('Verification code sent to your email.');
      setFpStep('otp');
      focusStepHeading();
    } catch (err: any) {
      setFpError(err.message || 'Unable to send OTP.');
    } finally {
      setFpLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFpError('');
    if (!fpOtp.trim() || fpOtp.trim().length < 4) {
      setFpError('Please enter the verification code from your email.');
      return;
    }
    setFpLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: fpEmail.trim(),
          otp: fpOtp.trim(),
          portal: 'customer',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.reset_session_token) {
        throw new Error(data.error || 'Invalid or expired verification code.');
      }
      setFpResetToken(data.reset_session_token);
      setFpStep('reset');
      focusStepHeading();
    } catch (err: any) {
      setFpError(err.message || 'OTP verification failed.');
    } finally {
      setFpLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFpError('');
    if (fpNewPassword.length < 6) {
      setFpError('New password must be at least 6 characters long.');
      return;
    }
    if (fpNewPassword !== fpConfirmPassword) {
      setFpError('Passwords do not match.');
      return;
    }
    setFpLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reset_session_token: fpResetToken,
          newPassword: fpNewPassword,
          portal: 'customer',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not reset password.');
      setShowForgotModal(false);
      setEmail(fpEmail.trim());
      setInfoMsg('Your password has been updated. Sign in with your new password below.');
      toast.success('Password reset successfully!');
    } catch (err: any) {
      setFpError(err.message || 'Password reset failed.');
    } finally {
      setFpLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FDFBF7]">
        <div className="size-10 border-4 border-[#C9732A]/30 border-t-[#C9732A] rounded-full animate-spin" />
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err: any) {
      setError(err.message || 'Invalid email or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#FDFBF7] text-slate-800 font-sans">

      {/* ── Left Luxury Visual Showcase (Desktop) ── */}
      <div
        className="hidden lg:flex lg:w-[50%] relative overflow-hidden flex-col justify-between p-12 xl:p-16"
        style={{
          backgroundImage: `url('https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1400&q=85&auto=format&fit=crop')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        {/* Soft dark gradient overlay */}
        <div className="absolute inset-0 bg-gradient-to-tr from-slate-950/90 via-slate-900/60 to-black/30" />

        {/* Brand Top Bar */}
        <div className="relative z-10 flex items-center gap-3">
          <Link to="/" className="flex items-center gap-2 bg-white/95 px-4 py-2 rounded-2xl shadow-lg backdrop-blur-md">
            <span className="font-display font-black text-xl tracking-tight text-[#2D6A4F]">Shrawello</span>
            <span className="text-[10px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full bg-[#C9732A]/10 text-[#C9732A]">
              Travel Hub
            </span>
          </Link>
        </div>

        {/* Inspirational Message & Badges */}
        <div className="relative z-10 max-w-md space-y-6">
          <div className="inline-flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/20 rounded-full px-4 py-1.5 text-white">
            <span className="material-symbols-outlined text-[16px] text-amber-400">diamond</span>
            <span className="text-[11px] font-bold tracking-wider uppercase">Private Traveler Portal</span>
          </div>

          <h1 className="text-4xl xl:text-5xl font-display font-black text-white leading-tight drop-shadow-lg">
            Every Great Journey<br />
            <span className="text-amber-300">Begins in Luxury.</span>
          </h1>

          <p className="text-white/80 text-sm font-normal leading-relaxed">
            Access your confirmed itineraries, 1-click boarding passes, secure family document vault, and 24/7 dedicated concierge assistance.
          </p>

          {/* Trust Highlights */}
          <div className="grid grid-cols-3 gap-3 pt-4 border-t border-white/15">
            <div className="bg-white/10 backdrop-blur-sm p-3 rounded-2xl border border-white/10 text-center">
              <span className="text-amber-300 font-black text-lg block">2,500+</span>
              <span className="text-white/70 text-[10px] font-bold uppercase">Trips Curated</span>
            </div>
            <div className="bg-white/10 backdrop-blur-sm p-3 rounded-2xl border border-white/10 text-center">
              <span className="text-amber-300 font-black text-lg block">4.9 ★</span>
              <span className="text-white/70 text-[10px] font-bold uppercase">Guest Rating</span>
            </div>
            <div className="bg-white/10 backdrop-blur-sm p-3 rounded-2xl border border-white/10 text-center">
              <span className="text-amber-300 font-black text-lg block">24/7</span>
              <span className="text-white/70 text-[10px] font-bold uppercase">Live Support</span>
            </div>
          </div>
        </div>

        {/* Footer quote */}
        <div className="relative z-10 text-[11px] text-white/50">
          © {new Date().getFullYear()} Shrawello Travel Hub. All rights reserved.
        </div>
      </div>

      {/* ── Right Panel: Sign In Form ── */}
      <div className="flex-1 flex flex-col justify-center items-center px-6 sm:px-12 lg:px-16 py-12 relative">
        {/* Subtle Ambient Orbs */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-br from-[#C9732A]/10 to-transparent rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-gradient-to-tr from-[#2D6A4F]/10 to-transparent rounded-full blur-3xl pointer-events-none" />

        {/* Mobile Header */}
        <div className="lg:hidden mb-8 text-center">
          <Link to="/" className="inline-flex items-center gap-2 mb-2">
            <span className="font-display font-black text-2xl tracking-tight text-[#2D6A4F]">Shrawello</span>
            <span className="text-[10px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full bg-[#C9732A]/10 text-[#C9732A]">
              Travel Hub
            </span>
          </Link>
          <p className="text-xs text-slate-500">Welcome to your private travel lounge</p>
        </div>

        <div className="w-full max-w-md relative z-10">
          {/* Header */}
          <div className="mb-8">
            <span className="text-[11px] font-black uppercase tracking-wider text-[#C9732A] bg-[#C9732A]/10 px-3 py-1 rounded-full inline-block mb-3">
              Customer Sign In
            </span>
            <h2 className="text-3xl font-display font-black text-slate-900 tracking-tight">
              Welcome back<span className="text-[#C9732A]">.</span>
            </h2>
            <p className="text-slate-500 text-xs sm:text-sm mt-1">
              Sign in to manage your upcoming getaways and travel documents.
            </p>
          </div>

          {/* Info Banner (Forgot Password guidance) */}
          {infoMsg && (
            <div role="status" className="flex items-start gap-3 mb-6 p-4 rounded-2xl text-xs bg-amber-50 border border-amber-200 text-amber-800 animate-in fade-in">
              <span className="material-symbols-outlined text-[18px] shrink-0 text-amber-600">info</span>
              <span>{infoMsg}</span>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div role="alert" className="flex items-center gap-3 mb-6 p-4 rounded-2xl text-xs bg-red-50 border border-red-200 text-red-600 animate-in fade-in">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Sign In Form with Double-Bezel tactile card */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#EDE8DF] shadow-sm">
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Email */}
              <div>
                <label htmlFor="customer-login-email" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                    mail
                  </span>
                  <input
                    id="customer-login-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="next"
                    required
                    autoFocus
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    onBlur={() => setEmailTouched(true)}
                    placeholder="name@example.com"
                    className="w-full h-12 pl-11 pr-4 rounded-xl text-xs sm:text-sm bg-[#FDFBF7] border border-[#EDE8DF] text-slate-800 outline-none transition-all focus:bg-white focus:border-[#C9732A] focus:ring-2 focus:ring-[#C9732A]/10"
                  />
                </div>
                {emailTouched && email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && (
                  <p className="mt-1.5 text-[11px] font-semibold text-rose-600">
                    Please enter a valid email address (for example, name@example.com).
                  </p>
                )}
              </div>

              {/* Password */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="customer-login-password" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={openForgotModal}
                    className="text-[11px] font-bold text-[#C9732A] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                    lock
                  </span>
                  <input
                    id="customer-login-password"
                    name="password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    required
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-12 pl-11 pr-11 rounded-xl text-xs sm:text-sm bg-[#FDFBF7] border border-[#EDE8DF] text-slate-800 outline-none transition-all focus:bg-white focus:border-[#C9732A] focus:ring-2 focus:ring-[#C9732A]/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {showPass ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Submit CTA */}
              <button
                id="customer-login-btn"
                type="submit"
                disabled={loading}
                className="w-full h-12 bg-gradient-to-r from-[#C9732A] to-[#E8935B] hover:opacity-95 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Verifying Credentials...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to Travel Hub</span>
                    <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </>
                )}
              </button>
            </form>

            {/* Divider */}
            <div className="flex items-center gap-3 my-6">
              <div className="flex-1 h-px bg-[#EDE8DF]" />
              <span className="text-[11px] font-medium text-slate-400">First time traveling with us?</span>
              <div className="flex-1 h-px bg-[#EDE8DF]" />
            </div>

            {/* Register Action */}
            <Link
              to="/customer/register"
              state={location.state}
              id="customer-register-link"
              className="w-full h-12 border border-[#EDE8DF] hover:border-[#C9732A] hover:bg-[#C9732A]/5 text-[#C9732A] font-bold rounded-xl text-xs sm:text-sm transition-all flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              Create Free Account
            </Link>
          </div>

          {/* Navigation Links */}
          <div className="mt-8 flex items-center justify-center gap-4 text-xs text-slate-500">
            <Link to="/" className="hover:text-slate-800 flex items-center gap-1 font-medium transition-colors">
              <span className="material-symbols-outlined text-[16px]">home</span>
              Return Home
            </Link>
            <span>•</span>
            <Link to="/packages" className="hover:text-slate-800 flex items-center gap-1 font-medium transition-colors">
              <span className="material-symbols-outlined text-[16px]">explore</span>
              Browse Tours
            </Link>
          </div>
        </div>
      </div>

      {/* Live 3-Step OTP Forgot Password Modal */}
      <PortalDialog
        open={showForgotModal}
        onClose={() => !fpLoading && setShowForgotModal(false)}
        title="Reset Your Password"
        maxWidthClass="max-w-md"
      >
        <div className="p-6 space-y-4">
          <h2
            ref={fpHeadingRef}
            tabIndex={-1}
            className="font-display font-bold text-base text-slate-900 outline-none"
          >
            {fpStep === 'email'
              ? 'Step 1: Enter Your Registered Email'
              : fpStep === 'otp'
              ? 'Step 2: Enter Verification Code'
              : 'Step 3: Choose a New Password'}
          </h2>

          {fpError && (
            <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {fpError}
            </div>
          )}

          {fpStep === 'email' && (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <p className="text-xs text-slate-500">
                We&apos;ll send a 6-digit verification code to your email so you can securely set a new password.
              </p>
              <div>
                <label htmlFor="fp-email" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Account Email
                </label>
                <input
                  id="fp-email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={fpEmail}
                  onChange={e => setFpEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#FDFBF7] border border-[#EDE8DF] text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
                />
              </div>
              <button
                type="submit"
                disabled={fpLoading}
                className="w-full h-11 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold disabled:opacity-50"
              >
                {fpLoading ? 'Sending Code...' : 'Send Verification Code'}
              </button>
            </form>
          )}

          {fpStep === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <p className="text-xs text-slate-500">
                Enter the code sent to <strong className="text-slate-800">{fpEmail}</strong>.
              </p>
              <div>
                <label htmlFor="fp-otp" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Verification Code (OTP)
                </label>
                <input
                  id="fp-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  required
                  value={fpOtp}
                  onChange={e => setFpOtp(e.target.value)}
                  placeholder="6-digit code"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#FDFBF7] border border-[#EDE8DF] text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:border-[#C9732A]"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={fpLoading}
                  onClick={() => {
                    setFpStep('email');
                    focusStepHeading();
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  Change email
                </button>
                <button
                  type="submit"
                  disabled={fpLoading}
                  className="px-5 h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  {fpLoading ? 'Verifying...' : 'Verify Code'}
                </button>
              </div>
            </form>
          )}

          {fpStep === 'reset' && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label htmlFor="fp-new-pass" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  New Password (min 6 characters)
                </label>
                <div className="relative">
                  <input
                    id="fp-new-pass"
                    type={fpShowPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={fpNewPassword}
                    onChange={e => setFpNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="w-full h-11 px-3.5 pr-10 rounded-xl bg-[#FDFBF7] border border-[#EDE8DF] text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
                  />
                  <button
                    type="button"
                    onClick={() => setFpShowPassword(p => !p)}
                    aria-label={fpShowPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {fpShowPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="fp-confirm-pass" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Confirm New Password
                </label>
                <input
                  id="fp-confirm-pass"
                  type={fpShowPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={fpConfirmPassword}
                  onChange={e => setFpConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#FDFBF7] border border-[#EDE8DF] text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
                />
              </div>
              <button
                type="submit"
                disabled={fpLoading}
                className="w-full h-11 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold disabled:opacity-50"
              >
                {fpLoading ? 'Updating Password...' : 'Save New Password'}
              </button>
            </form>
          )}
        </div>
      </PortalDialog>
    </div>
  );
};
