import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Banknote,
  BarChart3,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  CalendarClock,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Printer,
  Settings,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { LoginView } from './components/auth/LoginView.tsx';
import { SecurityModal } from './components/auth/SecurityModal.tsx';
import { DesktopZoomOverlay } from './components/common/DesktopZoomOverlay.tsx';
import { HelpProvider, HelpToggleButton } from './components/common/LiveHelpSystem.tsx';
import { PersonAvatar } from './components/common/UiPrimitives.tsx';
import { TrialLockScreen } from './components/common/TrialLockScreen.tsx';
import { MODULE_REGISTRY } from './config/modules.ts';
import { AppConfigProvider, useAppConfig } from './context/AppConfigContext.tsx';
import { BooksModule } from './modules/core/BooksModule.tsx';
import { DashboardModule } from './modules/core/DashboardModule.tsx';
import { EmployeesModule } from './modules/core/EmployeesModule.tsx';
import { ReservationsModule } from './modules/core/ReservationsModule.tsx';
import { ShiftsModule } from './modules/core/ShiftsModule.tsx';
import { VisitorsModule } from './modules/core/VisitorsModule.tsx';
import { FinesModule } from './modules/extended/FinesModule.tsx';
import { LoansModule } from './modules/extended/LoansModule.tsx';
import { MembersModule } from './modules/extended/MembersModule.tsx';
import { ReportsModule } from './modules/extended/ReportsModule.tsx';
import { SettingsModule } from './modules/extended/SettingsModule.tsx';
import { apiFetch, onTrialExpired, onUnauthorized, setAuthToken } from './services/api.ts';
import type { Book, LoanPrefill, ModuleId, SessionUser } from './types/library.ts';

const MODULE_ICONS: Record<ModuleId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  books: BookOpen,
  reservations: BookMarked,
  visitors: UserCheck,
  employees: Users,
  shifts: CalendarClock,
  loans: ArrowRightLeft,
  members: UserCog,
  fines: Banknote,
  reports: BarChart3,
  settings: Settings,
};

function AuthenticatedShell({
  currentUser,
  onSessionRefresh,
  onLogout,
}: {
  currentUser: SessionUser;
  onSessionRefresh: (user: SessionUser) => void;
  onLogout: () => void;
}) {
  const { getRoleLabel, settings } = useAppConfig();
  const [activeModule, setActiveModule] = useState<ModuleId>(
    currentUser.allowedModules?.[0] || 'dashboard'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [preselectedReserveBook, setPreselectedReserveBook] = useState<Book | null>(null);
  const [loanPrefill, setLoanPrefill] = useState<LoanPrefill | null>(null);
  const [securityOpen, setSecurityOpen] = useState(false);

  const allowedSet = new Set<ModuleId>(
    currentUser.allowedModules && currentUser.allowedModules.length > 0
      ? currentUser.allowedModules
      : ['dashboard']
  );

  useEffect(() => {
    if (!allowedSet.has(activeModule)) {
      setActiveModule(currentUser.allowedModules?.[0] || 'dashboard');
    }
  }, [activeModule, currentUser.allowedModules]);

  const coreList = MODULE_REGISTRY.filter((m) => m.group === 'core' && allowedSet.has(m.id));
  const extendedList = MODULE_REGISTRY.filter((m) => m.group === 'extended' && allowedSet.has(m.id));
  const activeConfig =
    MODULE_REGISTRY.find((m) => m.id === activeModule && allowedSet.has(m.id)) ||
    coreList[0] ||
    extendedList[0] ||
    MODULE_REGISTRY[0];

  return (
    <HelpProvider contextKey={`module.${activeConfig.id}`}>
      <div className="min-h-screen bg-[#F3F6FA] flex text-slate-900">
        {/* Mobile Sidebar Overlay */}
        {mobileMenuOpen && (
          <div
            className="no-print fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[2px] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Luminous White Elevated Sidebar */}
        <aside
          className={`no-print fixed lg:static inset-y-0 right-0 z-50 w-72 bg-white border-l border-slate-200/80 shadow-[0_0_40px_-15px_rgba(15,23,42,0.08)] flex flex-col justify-between transition-transform duration-200 lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="overflow-y-auto">
            {/* Compact Top Brand Header */}
            <div className="flex items-center justify-between px-5 pt-4 pb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 text-white flex items-center justify-center shadow-[0_6px_14px_-4px_rgba(37,99,235,0.45)] shrink-0">
                  <BookOpenCheck className="w-[18px] h-[18px]" />
                </div>
                <div className="text-[15px] font-extrabold text-blue-600 tracking-tight truncate">
                  {settings.library_name || 'پوهنتون غرجستان'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="lg:hidden p-1.5 text-slate-400 hover:text-slate-900 rounded-lg"
                aria-label="بستن منو"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Unified Navigation Menu */}
            <nav className="px-4 pb-5 space-y-5">
              {coreList.length > 0 && (
                <div className="space-y-1.5">
                  {coreList.map((item) => {
                    const Icon = MODULE_ICONS[item.id];
                    const isActive = activeConfig.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-help={`nav.${item.id}`}
                        onClick={() => {
                          setActiveModule(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3.5 px-4 py-3 text-[14px] font-semibold rounded-xl transition-all duration-150 cursor-pointer ${
                          isActive
                            ? 'bg-gradient-to-l from-blue-600 to-blue-500 text-white shadow-[0_10px_20px_-6px_rgba(37,99,235,0.45)]'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                        }`}
                      >
                        <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                        <span className="truncate">{item.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {extendedList.length > 0 && (
                <div className={`${coreList.length > 0 ? 'pt-4 border-t border-slate-100' : ''} space-y-1.5`}>
                  <div className="px-4 pb-1 text-xs font-bold text-slate-400">
                    گردش امانت و مدیریت جامع
                  </div>
                  {extendedList.map((item) => {
                    const Icon = MODULE_ICONS[item.id];
                    const isActive = activeConfig.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-help={`nav.${item.id}`}
                        onClick={() => {
                          setActiveModule(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3.5 px-4 py-3 text-[14px] font-semibold rounded-xl transition-all duration-150 cursor-pointer ${
                          isActive
                            ? 'bg-gradient-to-l from-blue-600 to-blue-500 text-white shadow-[0_10px_20px_-6px_rgba(37,99,235,0.45)]'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                        }`}
                      >
                        <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                        <span className="truncate">{item.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </nav>
          </div>

          {/* User Profile Card */}
          <div className="p-4 border-t border-slate-100">
            <div className="bg-slate-50/90 border border-slate-200/70 rounded-2xl p-3.5">
              <div className="flex items-center gap-3">
                <PersonAvatar name={currentUser.fullName} tone="blue" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{currentUser.fullName}</div>
                  <div className="text-[11px] font-medium text-slate-500 mt-0.5 truncate">
                    {getRoleLabel(currentUser.role) || currentUser.roleLabel}
                  </div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-help="sidebar.changePassword"
                  onClick={() => setSecurityOpen(true)}
                  className="flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200/80 hover:text-blue-600 hover:border-blue-200 hover:bg-blue-50/50 rounded-xl transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>تغییر رمز</span>
                </button>
                <button
                  type="button"
                  data-help="sidebar.logout"
                  onClick={onLogout}
                  className="flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200/80 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50/50 rounded-xl transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>خروج</span>
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Luminous Content Canvas */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Clean Top Bar */}
          <header className="no-print sticky top-0 z-30 bg-[#F3F6FA]/85 backdrop-blur-md px-5 md:px-10 py-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl shadow-2xs"
                aria-label="باز کردن منو"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-2xl md:text-[26px] font-extrabold text-slate-900 tracking-tight truncate">
                  {activeConfig.title}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <HelpToggleButton />
              <button
                type="button"
                data-help="header.print"
                onClick={() => window.print()}
                title="چاپ نمای فعلی"
                className="p-2.5 bg-white border border-slate-200/80 text-slate-600 hover:text-blue-600 hover:border-blue-200 rounded-xl shadow-2xs transition-all cursor-pointer"
              >
                <Printer className="w-4 h-4" />
              </button>
            </div>
          </header>

          <main className="flex-1 px-5 md:px-10 pb-10 max-w-[1440px] w-full mx-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeConfig.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeConfig.id === 'dashboard' && (
                  <DashboardModule currentUser={currentUser} onNavigate={setActiveModule} />
                )}
                {activeConfig.id === 'books' && (
                  <BooksModule
                    currentUser={currentUser}
                    onQuickReserve={
                      allowedSet.has('reservations')
                        ? (book) => {
                            setPreselectedReserveBook(book);
                            setActiveModule('reservations');
                          }
                        : undefined
                    }
                    onQuickLoan={
                      allowedSet.has('loans')
                        ? (book) => {
                            setLoanPrefill({ kind: 'book', book });
                            setActiveModule('loans');
                          }
                        : undefined
                    }
                  />
                )}
                {activeConfig.id === 'reservations' && (
                  <ReservationsModule
                    currentUser={currentUser}
                    preselectedBook={preselectedReserveBook}
                    onClearPreselected={() => setPreselectedReserveBook(null)}
                    onIssueLoan={
                      allowedSet.has('loans')
                        ? (reservation) => {
                            setLoanPrefill({ kind: 'reservation', reservation });
                            setActiveModule('loans');
                          }
                        : undefined
                    }
                  />
                )}
                {activeConfig.id === 'visitors' && <VisitorsModule currentUser={currentUser} />}
                {activeConfig.id === 'employees' && (
                  <EmployeesModule currentUser={currentUser} onSessionRefresh={onSessionRefresh} />
                )}
                {activeConfig.id === 'shifts' && <ShiftsModule currentUser={currentUser} />}

                {activeConfig.id === 'loans' && (
                  <LoansModule
                    currentUser={currentUser}
                    prefill={loanPrefill}
                    onClearPrefill={() => setLoanPrefill(null)}
                  />
                )}

                {activeConfig.id === 'members' && (
                  <MembersModule
                    currentUser={currentUser}
                    onQuickLoan={
                      allowedSet.has('loans')
                        ? (member) => {
                            setLoanPrefill({ kind: 'member', member });
                            setActiveModule('loans');
                          }
                        : undefined
                    }
                  />
                )}

                {activeConfig.id === 'fines' && <FinesModule currentUser={currentUser} />}

                {activeConfig.id === 'reports' && <ReportsModule />}

                {activeConfig.id === 'settings' && (
                  <SettingsModule currentUser={currentUser} onSessionRefresh={onSessionRefresh} />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <SecurityModal open={securityOpen} onClose={() => setSecurityOpen(false)} currentUser={currentUser} />
        <DesktopZoomOverlay />
      </div>
    </HelpProvider>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [trialLocked, setTrialLocked] = useState<{ clockRollback?: boolean; tampered?: boolean } | null>(null);
  const [retryingTrial, setRetryingTrial] = useState(false);
  const [authHelpContext, setAuthHelpContext] = useState<string>('auth.login.manager');

  async function checkBootStatus() {
    try {
      const trial = await apiFetch<{
        expired: boolean;
        clockRollback?: boolean;
        tampered?: boolean;
      }>('/api/trial-status');
      if (trial.expired) {
        setTrialLocked({ clockRollback: trial.clockRollback, tampered: trial.tampered });
        return;
      }
      setTrialLocked(null);
      const status = await apiFetch<{ needsSetup: boolean }>('/api/auth/status');
      setNeedsSetup(status.needsSetup);
    } catch {
      setNeedsSetup(false);
    } finally {
      setBooting(false);
      setRetryingTrial(false);
    }
  }

  useEffect(() => {
    checkBootStatus();
  }, []);

  useEffect(() => {
    return onUnauthorized(() => {
      setCurrentUser(null);
      apiFetch<{ needsSetup: boolean }>('/api/auth/status')
        .then((res) => setNeedsSetup(res.needsSetup))
        .catch(() => {});
    });
  }, []);

  useEffect(() => {
    return onTrialExpired((info) => {
      setAuthToken(null);
      setCurrentUser(null);
      setTrialLocked(info);
    });
  }, []);

  function handleLogout() {
    setAuthToken(null);
    setCurrentUser(null);
    apiFetch<{ needsSetup: boolean }>('/api/auth/status')
      .then((res) => setNeedsSetup(res.needsSetup))
      .catch(() => {});
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] flex items-center justify-center">
        <div className="card-3d px-6 py-4 text-sm font-semibold text-slate-600">
          در حال آماده‌سازی سامانه کتابخانه مرکزی پوهنتون غرجستان...
        </div>
      </div>
    );
  }

  if (trialLocked) {
    return (
      <>
        <TrialLockScreen
          clockRollback={trialLocked.clockRollback}
          tampered={trialLocked.tampered}
          retrying={retryingTrial}
          onRetry={() => {
            setRetryingTrial(true);
            checkBootStatus();
          }}
        />
        <DesktopZoomOverlay />
      </>
    );
  }

  if (!currentUser) {
    return (
      <HelpProvider contextKey={authHelpContext}>
        <LoginView
          needsSetup={needsSetup}
          onHelpContextChange={setAuthHelpContext}
          onAuthenticated={(user) => {
            setNeedsSetup(false);
            setCurrentUser(user);
          }}
        />
        <DesktopZoomOverlay />
      </HelpProvider>
    );
  }

  return (
    <AppConfigProvider authenticated={Boolean(currentUser)}>
      <AuthenticatedShell
        currentUser={currentUser}
        onSessionRefresh={setCurrentUser}
        onLogout={handleLogout}
      />
    </AppConfigProvider>
  );
}
