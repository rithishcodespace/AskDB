import React, { useState, useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { setUser, setAuthToken } from './store/authSlice';
import { 
  ArrowLeft, 
  ArrowRight, 
  User, 
  Mail, 
  Lock, 
  Eye, 
  EyeOff,
  AlertCircle,
  Loader2
} from 'lucide-react';
import postgresLogo from './assets/postgres-exact-tight.png';
import mysqlLogo from './assets/mysql-exact-tight.png';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '724191775115-ucph7ka0m8tgnnrm1r2r5gbob92qv5su.apps.googleusercontent.com';
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

// Brand Logo - Stylized C-ring with center dot matching landing page
const AskDBIcon = ({ size = 28 }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 28 28" 
    fill="none" 
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="authAskdbGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ec4899" />
        <stop offset="50%" stopColor="#a855f7" />
        <stop offset="100%" stopColor="#6366f1" />
      </linearGradient>
    </defs>
    <path
      d="M23 8.8 A 11.5 11.5 0 1 0 23 19.2 L 18 19.2 A 6.5 6.5 0 1 1 18 8.8 Z"
      fill="url(#authAskdbGrad)"
    />
    <circle cx="14" cy="14" r="3.2" fill="url(#authAskdbGrad)" />
  </svg>
);

// Google 4-Color SVG Icon
const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" className="shrink-0">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
  </svg>
);

// SQLite Purple Database Cylinder Icon
const SQLiteIcon = ({ size = 28 }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="#7c3aed" 
    strokeWidth="2" 
    strokeLinecap="round" 
    strokeLinejoin="round"
  >
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5" />
    <path d="M4 11v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V11" />
  </svg>
);

export default function AuthPage({ initialMode = 'signup', onBackToHome, onAuthSuccess }) {
  const dispatch = useDispatch();
  const [mode, setMode] = useState(initialMode); // 'signup' or 'login'
  const [showPassword, setShowPassword] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState(null);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: ''
  });

  // Check URL query parameters for errors returned from Google redirect
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes('error=')) {
      const params = new URLSearchParams(hash.substring(hash.indexOf('?')));
      const err = params.get('error');
      if (err) setAuthError(decodeURIComponent(err));
    }
  }, []);

  // Listen for postMessage from Google OAuth popup window
  useEffect(() => {
    const handleAuthMessage = (event) => {
      if (event.data && event.data.type === 'GOOGLE_AUTH_SUCCESS') {
        const user = event.data.user;
        const token = event.data.token;
        if (token) {
          dispatch(setAuthToken(token));
        }
        if (user && onAuthSuccess) {
          dispatch(setUser(user));
          setLoadingGoogle(false);
          onAuthSuccess(user);
        }
      }
    };

    window.addEventListener('message', handleAuthMessage);
    return () => window.removeEventListener('message', handleAuthMessage);
  }, [onAuthSuccess]);

  // Primary Google Login Handler: Launches standard OAuth 2.0 Authorization Code Flow
  const handleGoogleSignIn = () => {
    setAuthError(null);
    setLoadingGoogle(true);
    launchOAuthPopup();
  };

  const launchOAuthPopup = () => {
    const width = 500;
    const height = 620;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
    
    const popupUrl = `${API_URL}/api/auth/google`;
    const popup = window.open(
      popupUrl,
      'askdb_google_auth',
      `width=${width},height=${height},left=${left},top=${top},status=no,menubar=no`
    );

    if (!popup || popup.closed || typeof popup.closed === 'undefined') {
      // Browser popup blocker prevented popup, fallback to full-page redirect
      window.location.href = popupUrl;
      return;
    }

    // Monitor popup window
    const checkTimer = setInterval(() => {
      try {
        if (!popup || popup.closed) {
          clearInterval(checkTimer);
          setLoadingGoogle(false);
          const saved = localStorage.getItem('askdb_user');
          if (saved) {
            const userObj = JSON.parse(saved);
            if (onAuthSuccess) onAuthSuccess(userObj);
          }
        }
      } catch (e) {
        // Cross-origin restriction while on Google page
      }
    }, 600);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setAuthError(null);

    const email = formData.email.trim();
    const password = formData.password;
    const name = formData.name.trim();

    if (!email || !password) {
      setAuthError('Please enter both email and password.');
      return;
    }

    if (isSignup && !name) {
      setAuthError('Please enter your full name.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSignup ? `${API_URL}/api/auth/signup` : `${API_URL}/api/auth/login`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password, name })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Authentication failed. Please check your credentials.');
      }

      if (data.token) {
        dispatch(setAuthToken(data.token));
      }
      if (data.user) {
        dispatch(setUser(data.user));
        if (onAuthSuccess) {
          onAuthSuccess(data.user);
        }
      }
    } catch (err) {
      setAuthError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const isSignup = mode === 'signup';

  return (
    <div className="relative min-h-screen min-h-[100dvh] w-full bg-white flex font-sans overflow-x-hidden selection:bg-purple-100 selection:text-purple-900">
      
      {/* Left Column: Form Content */}
      <div className="w-full lg:w-[50%] xl:w-[48%] flex flex-col justify-between px-8 py-7 sm:px-12 sm:py-9 lg:px-14 lg:py-8 z-10 bg-white min-h-screen lg:min-h-[100dvh]">
        
        {/* Top bar: Back to home link & Brand */}
        <div className="w-full max-w-[400px] mx-auto my-auto">
          {/* Back to home link */}
          <button 
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-indigo-600 transition-colors mb-5 cursor-pointer group"
          >
            <ArrowLeft size={15} className="transition-transform group-hover:-translate-x-0.5" />
            <span>Back to home</span>
          </button>

          {/* AskDB Brand Logo */}
          <div className="flex items-center gap-2.5 select-none mb-6">
            <AskDBIcon size={28} />
            <div className="flex flex-col">
              <span className="text-[20px] font-extrabold tracking-[-0.03em] text-slate-900 leading-none">
                AskDB
              </span>
              <span className="text-[9px] font-bold tracking-[0.16em] text-indigo-500 uppercase mt-0.5">
                AI Database Assistant
              </span>
            </div>
          </div>

          {/* Form Header */}
          <div className="mb-5">
            <h1 className="text-[26px] font-extrabold tracking-[-0.035em] text-slate-900 mb-1.5 leading-tight">
              {isSignup ? 'Create an account' : 'Welcome back'}
            </h1>
            <p className="text-[13.5px] font-normal leading-[1.45] text-slate-500">
              {isSignup 
                ? 'Get started with AskDB and explore your data with natural language.'
                : 'Enter your credentials to access your database assistant.'}
            </p>
          </div>

          {/* Error Message Alert */}
          {authError && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/90 p-3 text-[12.5px] text-rose-700 animate-in fade-in duration-200">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600" />
              <div className="flex-1 leading-snug">
                <span>{authError}</span>
              </div>
              <button 
                onClick={() => setAuthError(null)}
                className="text-rose-500 hover:text-rose-700 font-bold ml-1 text-[13px] cursor-pointer"
              >
                ×
              </button>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {/* Full Name (Sign up only) */}
            {isSignup && (
              <div>
                <label className="block text-[12.5px] font-semibold text-slate-800 mb-1">
                  Full name
                </label>
                <div className="relative flex items-center">
                  <User size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Alex Morgan"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-50 transition-all"
                  />
                </div>
              </div>
            )}

            {/* Email Address */}
            <div>
              <label className="block text-[12.5px] font-semibold text-slate-800 mb-1">
                Email address
              </label>
              <div className="relative flex items-center">
                <Mail size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                <input
                  type="email"
                  placeholder="you@example.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-50 transition-all"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[12.5px] font-semibold text-slate-800">
                  Password
                </label>
                {!isSignup && (
                  <a href="#forgot" className="text-[12px] font-medium text-indigo-600 hover:text-indigo-700 transition-colors">
                    Forgot password?
                  </a>
                )}
              </div>
              <div className="relative flex items-center">
                <Lock size={16} className="absolute left-3.5 text-slate-400 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-50 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-slate-400 hover:text-slate-600 cursor-pointer p-1"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {/* Submit CTA Button */}
            <button
              type="submit"
              disabled={submitting}
              className="mt-1 h-10 w-full rounded-xl bg-indigo-600 font-semibold text-[14px] text-white shadow-[0_4px_12px_rgba(79,70,229,0.3)] hover:bg-indigo-700 hover:shadow-[0_6px_18px_rgba(79,70,229,0.4)] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer flex items-center justify-center gap-2 group disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>{isSignup ? 'Creating account...' : 'Signing in...'}</span>
                </>
              ) : (
                <>
                  <span>{isSignup ? 'Create account' : 'Sign in'}</span>
                  <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5 stroke-[2.5]" />
                </>
              )}
            </button>

            {/* OR Divider */}
            <div className="relative my-1 flex items-center justify-center">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <span className="relative bg-white px-2.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                OR
              </span>
            </div>

            {/* Continue with Google */}
            <button
              type="button"
              disabled={loadingGoogle}
              onClick={handleGoogleSignIn}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white font-semibold text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:bg-slate-50 hover:border-slate-300 transition-all cursor-pointer flex items-center justify-center gap-2.5 active:bg-slate-100 disabled:opacity-60"
            >
              {loadingGoogle ? (
                <Loader2 size={16} className="animate-spin text-indigo-600" />
              ) : (
                <GoogleIcon />
              )}
              <span>{loadingGoogle ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>

            {/* Toggle Mode Link */}
            <div className="mt-1 text-center text-[13px] text-slate-500">
              <span>{isSignup ? 'Already have an account?' : "Don't have an account?"} </span>
              <button
                type="button"
                onClick={() => {
                  setMode(isSignup ? 'login' : 'signup');
                  setAuthError(null);
                }}
                className="font-bold text-indigo-600 hover:text-indigo-700 transition-colors cursor-pointer ml-1"
              >
                {isSignup ? 'Sign In' : 'Sign Up'}
              </button>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="w-full max-w-[400px] mx-auto pt-2">
          <p className="text-[11.5px] text-slate-400 text-left">
            © 2026 AskDB. All rights reserved.
          </p>
        </div>
      </div>

      {/* Right Column: Visual Showcase & Laptop Illustration */}
      <div className="hidden lg:flex flex-1 relative bg-gradient-to-br from-[#eff3ff] via-[#f5f3ff] to-[#faf5ff] border-l border-purple-100/60 flex-col justify-center items-center px-8 xl:px-12 py-10 overflow-hidden select-none">
        
        {/* Soft ambient lighting radial glows */}
        <div 
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] [background:radial-gradient(circle,rgba(168,85,247,0.14)_0%,rgba(99,102,241,0.07)_45%,transparent_70%)]" 
          aria-hidden="true" 
        />

        {/* Content Container */}
        <div className="relative z-10 w-full max-w-[540px] flex flex-col items-center">
          
          {/* Header Text */}
          <div className="text-left w-full mb-8">
            <h2 className="text-[36px] xl:text-[40px] font-extrabold leading-[1.12] tracking-[-0.035em] text-slate-900 mb-2.5">
              Explore Your Data<br />
              with <span className="bg-gradient-to-r from-purple-600 to-indigo-600 bg-clip-text text-transparent">AskDB</span>
            </h2>
            <p className="text-[15px] font-normal leading-[1.6] text-slate-500 max-w-[390px]">
              Ask questions, run SQL, and get insights from your database in seconds.
            </p>
          </div>

          {/* Visual Showcase Stage */}
          <div className="relative w-full max-w-[520px] h-[370px] flex items-center justify-center">
            
            {/* Ground Ambient Reflection Shadow */}
            <div className="absolute bottom-5 left-[30px] w-[450px] h-[38px] rounded-full bg-purple-200/60 blur-xl pointer-events-none" />

            {/* Dotted Orbit Connector Arc Line */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 520 370" fill="none">
              <path 
                d="M 132 50 C 220 20, 335 28, 385 70 C 428 108, 460 138, 485 186" 
                stroke="#c4b5fd" 
                strokeWidth="2" 
                strokeDasharray="5 6" 
                strokeLinecap="round"
              />
            </svg>

            {/* Sparkle Burst Lines (Top-Left of Screen) */}
            <div className="absolute top-[96px] left-[48px] pointer-events-none flex flex-col items-start z-10">
              <div className="w-[12px] h-[3px] bg-[#4f46e5] rounded-full rotate-[-25deg] mb-1.5 shadow-sm" />
              <div className="w-[16px] h-[3px] bg-[#4f46e5] rounded-full rotate-[15deg] ml-1.5 mb-1.5 shadow-sm" />
              <div className="w-[11px] h-[3px] bg-[#4f46e5] rounded-full rotate-[45deg] ml-3.5 shadow-sm" />
            </div>

            {/* Floating Database Badge 1: PostgreSQL (Top-Left) */}
            <div className="absolute top-[22px] left-[104px] z-20 flex h-[56px] w-[56px] items-center justify-center rounded-[16px] border border-slate-100 bg-white shadow-[0_14px_32px_-6px_rgba(79,70,229,0.2),0_2px_8px_-2px_rgba(0,0,0,0.04)] transition-transform hover:-translate-y-1 duration-300">
              <img src={postgresLogo} alt="PostgreSQL" width={34} height={34} loading="lazy" decoding="async" className="w-[34px] h-[34px] object-contain select-none pointer-events-none" />
            </div>

            {/* Floating Database Badge 2: MySQL (Top-Right) */}
            <div className="absolute top-[42px] right-[106px] z-20 flex h-[56px] w-[56px] items-center justify-center rounded-[16px] border border-slate-100 bg-white shadow-[0_14px_32px_-6px_rgba(79,70,229,0.2),0_2px_8px_-2px_rgba(0,0,0,0.04)] transition-transform hover:-translate-y-1 duration-300">
              <img src={mysqlLogo} alt="MySQL" width={34} height={34} loading="lazy" decoding="async" className="w-[34px] h-[34px] object-contain select-none pointer-events-none" />
            </div>

            {/* Floating Database Badge 3: SQLite (Far-Right) */}
            <div className="absolute top-[158px] right-[6px] z-20 flex h-[56px] w-[56px] items-center justify-center rounded-[16px] border border-slate-100 bg-white shadow-[0_14px_32px_-6px_rgba(79,70,229,0.2),0_2px_8px_-2px_rgba(0,0,0,0.04)] transition-transform hover:-translate-y-1 duration-300">
              <SQLiteIcon size={30} />
            </div>

            {/* Centerpiece: Open Laptop */}
            <div className="relative z-10 w-[335px] sm:w-[355px] flex flex-col items-center ml-12">
              
              {/* Laptop Screen Outer Bezel */}
              <div className="w-[325px] sm:w-[345px] h-[208px] sm:h-[220px] rounded-[18px] bg-gradient-to-b from-[#5c4ce4] to-[#4335c4] p-[5px] shadow-[0_24px_50px_-10px_rgba(67,53,196,0.38),0_0_0_1px_rgba(99,102,241,0.25)]">
                
                {/* Screen Display */}
                <div className="w-full h-full rounded-[13px] bg-white p-3.5 flex flex-col justify-between overflow-hidden shadow-inner">
                  
                  {/* Top Bar: Window Dots */}
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                  </div>

                  {/* SQL Code Snippet Box */}
                  <div className="w-full rounded-[8px] bg-[#f8f6ff] border border-purple-100 px-3 py-2.5">
                    <div className="font-mono text-[10.5px] leading-[1.55] text-slate-800">
                      <div>
                        <span className="font-bold text-purple-700">SELECT</span> *
                      </div>
                      <div>
                        <span className="font-bold text-purple-700">FROM</span> sales
                      </div>
                      <div>
                        <span className="font-bold text-purple-700">WHERE</span> region = <span className="text-purple-900 font-semibold">'South'</span>;
                      </div>
                    </div>
                  </div>

                  {/* Lower Section: Mini Data List + Bar Chart */}
                  <div className="flex items-end justify-between px-1 pt-1.5">
                    
                    {/* Left: 3 Metric Line Placeholders */}
                    <div className="flex flex-col gap-1.5 w-[95px]">
                      <div className="h-2 w-full rounded-full bg-slate-200" />
                      <div className="h-2 w-[75%] rounded-full bg-slate-200" />
                      <div className="h-2 w-[90%] rounded-full bg-slate-200" />
                    </div>

                    {/* Right: 4-Bar Vertical Chart */}
                    <div className="flex items-end gap-1.5 h-[38px] pb-0.5">
                      <div className="w-[8px] h-[12px] rounded-t-[3px] bg-indigo-600" />
                      <div className="w-[8px] h-[19px] rounded-t-[3px] bg-indigo-600" />
                      <div className="w-[8px] h-[28px] rounded-t-[3px] bg-indigo-600" />
                      <div className="w-[8px] h-[38px] rounded-t-[3px] bg-indigo-600" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Laptop Lower Base / Keyboard Tray */}
              <div className="relative w-[365px] sm:w-[385px] h-[12px] -mt-[1px] rounded-b-[10px] bg-gradient-to-b from-[#e2e8f0] to-[#cbd5e1] shadow-[0_14px_28px_-4px_rgba(15,23,42,0.18)] flex justify-center">
                <div className="w-[46px] h-[3px] bg-slate-300 rounded-b-sm" />
              </div>
            </div>

            {/* 3D Database Cylinder Stack */}
            <div className="absolute bottom-[20px] left-[16px] z-20 pointer-events-none drop-shadow-[0_16px_24px_rgba(109,40,217,0.32)]">
              <svg width="94" height="114" viewBox="0 0 94 114" fill="none" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="cylBodyGradBig" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#8b5cf6" />
                    <stop offset="35%" stopColor="#a78bfa" />
                    <stop offset="70%" stopColor="#c4b5fd" />
                    <stop offset="100%" stopColor="#7c3aed" />
                  </linearGradient>

                  <linearGradient id="cylCapGradBig" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#f3e8ff" />
                    <stop offset="50%" stopColor="#e9d5ff" />
                    <stop offset="100%" stopColor="#c084fc" />
                  </linearGradient>

                  <linearGradient id="rimGlowBig" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="rgba(255,255,255,0.85)" />
                    <stop offset="50%" stopColor="rgba(255,255,255,0.45)" />
                    <stop offset="100%" stopColor="rgba(255,255,255,0.15)" />
                  </linearGradient>
                </defs>

                <path d="M 5 66 L 5 89 C 5 102, 89 102, 89 89 L 89 66 Z" fill="url(#cylBodyGradBig)" />
                <ellipse cx="47" cy="89" rx="42" ry="12.5" fill="url(#cylBodyGradBig)" />
                <ellipse cx="47" cy="66" rx="42" ry="12" fill="#a78bfa" stroke="url(#rimGlowBig)" strokeWidth="1.3" />

                <path d="M 5 40 L 5 63 C 5 76, 89 76, 89 63 L 89 40 Z" fill="url(#cylBodyGradBig)" />
                <ellipse cx="47" cy="63" rx="42" ry="12" fill="url(#cylBodyGradBig)" />
                <ellipse cx="47" cy="40" rx="42" ry="12" fill="#a78bfa" stroke="url(#rimGlowBig)" strokeWidth="1.3" />

                <path d="M 5 15 L 5 37 C 5 50, 89 50, 89 37 L 89 15 Z" fill="url(#cylBodyGradBig)" />
                <ellipse cx="47" cy="37" rx="42" ry="12" fill="url(#cylBodyGradBig)" />
                <ellipse cx="47" cy="15" rx="42" ry="12" fill="url(#cylCapGradBig)" stroke="url(#rimGlowBig)" strokeWidth="1.5" />
              </svg>
            </div>

          </div>
        </div>
      </div>

    </div>
  );
}
