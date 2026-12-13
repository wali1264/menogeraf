import React, { useState } from 'react';
import { ArrowRight, BookOpenCheck, Eye, EyeOff, KeyRound, Lock, ShieldAlert, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch, setAuthToken } from '../../services/api.ts';
import type { SessionUser } from '../../types/library.ts';

export function LoginView({
  needsSetup,
  onAuthenticated,
}: {
  needsSetup: boolean;
  onAuthenticated: (user: SessionUser) => void;
}) {
  const [loginTab, setLoginTab] = useState<'manager' | 'staff'>('manager');
  const [recoveryMode, setRecoveryMode] = useState(false);

  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('استاد محمدحسین رضایی');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [masterKey, setMasterKey] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function handleTabSwitch(tab: 'manager' | 'staff') {
    setLoginTab(tab);
    setRecoveryMode(false);
    setError('');
    if (tab === 'manager') {
      setUsername('admin');
    } else if (username === 'admin') {
      setUsername('');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (recoveryMode) {
      if (newPassword.length < 6) {
        setError('رمز عبور جدید مدیر باید حداقل ۶ کاراکتر باشد.');
        return;
      }
      if (newPassword !== confirmNewPassword) {
        setError('تکرار رمز عبور جدید مطابقت ندارد.');
        return;
      }

      setLoading(true);
      try {
        const data = await apiFetch<{ token: string; user: SessionUser }>('/api/auth/recover-manager', {
          method: 'POST',
          body: JSON.stringify({ masterKey, newPassword }),
        });
        setAuthToken(data.token);
        onAuthenticated(data.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'بازیابی ناموفق بود.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (needsSetup) {
      if (password.length < 6) {
        setError('رمز عبور مدیر باید حداقل ۶ کاراکتر باشد.');
        return;
      }
      if (password !== confirmPassword) {
        setError('تکرار رمز عبور مطابقت ندارد.');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const body = needsSetup ? { username, password, fullName } : { username, password };
      const data = await apiFetch<{ token: string; user: SessionUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق بود.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F3F6FA] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[420px] bg-white border border-slate-200/80 rounded-3xl p-7 sm:p-8 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.14)]"
      >
        {/* Compact Brand Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 text-white flex items-center justify-center shadow-[0_8px_18px_-4px_rgba(37,99,235,0.45)] mb-3">
            <BookOpenCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">پوهنتون غرجستان</h1>
          <p className="text-xs font-medium text-slate-500 mt-1">
            {recoveryMode
              ? 'بازیابی رمز عبور مدیر با شاه‌کلید'
              : needsSetup
              ? 'تنظیم اولیه نام کاربری و رمز مدیر سیستم'
              : 'ورود به سامانه مدیریت کتابخانه'}
          </p>
        </div>

        {/* Role Segmented Toggle */}
        {!needsSetup && !recoveryMode && (
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100/90 border border-slate-200/70 rounded-2xl mb-6">
            <button
              type="button"
              onClick={() => handleTabSwitch('manager')}
              className={`flex items-center justify-center gap-2 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                loginTab === 'manager'
                  ? 'bg-white text-blue-600 shadow-sm border border-slate-200/60'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>مدیریت</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('staff')}
              className={`flex items-center justify-center gap-2 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
                loginTab === 'staff'
                  ? 'bg-white text-blue-600 shadow-sm border border-slate-200/60'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>کارمندان</span>
            </button>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {recoveryMode ? (
            <>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">شاه‌کلید بازیابی</label>
                <input
                  type="text"
                  value={masterKey}
                  onChange={(e) => setMasterKey(e.target.value.toUpperCase())}
                  required
                  dir="ltr"
                  placeholder="GHU-XXXX-XXXX"
                  className="w-full px-4 py-2.5 text-sm font-mono-code tracking-wider bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور جدید (حداقل ۶ کاراکتر)</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    dir="ltr"
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 text-sm font-mono-code bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">تکرار رمز عبور جدید</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                  dir="ltr"
                  placeholder="••••••••"
                  className="w-full px-4 py-2.5 text-sm font-mono-code bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 text-sm font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer mt-2"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>{loading ? 'در حال بازنشانی...' : 'تغییر رمز و ورود مدیر'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRecoveryMode(false);
                  setError('');
                }}
                className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>بازگشت به ورود عادی</span>
              </button>
            </>
          ) : (
            <>
              {needsSetup && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">نام و تخلص مدیر</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    className="w-full px-4 py-2.5 text-sm bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">نام کاربری</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  dir="ltr"
                  placeholder={loginTab === 'manager' ? 'admin' : 'samira'}
                  className="w-full px-4 py-2.5 text-sm font-mono-code bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">رمز عبور</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    dir="ltr"
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 text-sm font-mono-code bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {needsSetup && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">تکرار رمز عبور</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    dir="ltr"
                    placeholder="••••••••"
                    className="w-full px-4 py-2.5 text-sm font-mono-code bg-slate-50/80 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 text-sm font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer mt-2"
              >
                <Lock className="w-4 h-4" />
                <span>
                  {loading
                    ? 'در حال ورود...'
                    : needsSetup
                    ? 'ثبت رمز و ورود به سامانه'
                    : 'ورود به سامانه'}
                </span>
              </button>

              {!needsSetup && loginTab === 'manager' && (
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryMode(true);
                    setError('');
                  }}
                  className="w-full py-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer text-center"
                >
                  رمز عبور را فراموش کرده‌اید؟ بازیابی با شاه‌کلید
                </button>
              )}
            </>
          )}
        </form>
      </motion.div>
    </div>
  );
}
