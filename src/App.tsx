import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { boot, useApp } from '@/store/app';
import { AppShell } from '@/components/layout/AppShell';
import { Toaster } from '@/components/ui/Toaster';
import { ConfirmHost } from '@/components/ui/Confirm';
import { TxFormSheet } from '@/components/tx/TxForm';
import { TxDetailSheet } from '@/components/tx/TxDetail';
import { Onboarding } from '@/pages/Onboarding';
import { Dashboard } from '@/pages/Dashboard';
import { ConfigMissing } from '@/pages/ConfigMissing';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';

const Transactions = lazy(() => import('@/pages/Transactions').then((m) => ({ default: m.Transactions })));
const Today = lazy(() => import('@/pages/Today').then((m) => ({ default: m.Today })));
const Budget = lazy(() => import('@/pages/Budget').then((m) => ({ default: m.Budget })));
const Reports = lazy(() => import('@/pages/Reports').then((m) => ({ default: m.Reports })));
const ActivityLog = lazy(() => import('@/pages/Activity').then((m) => ({ default: m.ActivityLog })));
const Settings = lazy(() => import('@/pages/Settings').then((m) => ({ default: m.Settings })));
const Profile = lazy(() => import('@/pages/Profile').then((m) => ({ default: m.Profile })));
const Stats = lazy(() => import('@/pages/Stats').then((m) => ({ default: m.Stats })));

function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || el.classList.contains('hide')) return;
  el.classList.add('hide');
  setTimeout(() => el.remove(), 400);
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function App() {
  const phase = useApp((s) => s.phase);

  useEffect(() => {
    void boot();
  }, []);

  useEffect(() => {
    if (phase !== 'boot') hideSplash();
  }, [phase]);

  if (phase === 'boot') return null;
  if (phase === 'config') return <ConfigMissing />;

  return (
    <ErrorBoundary>
    <BrowserRouter>
      <ScrollToTop />
      {phase === 'ready' ? (
        <AppShell>
          <Suspense fallback={<div className="h-64" />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/transaksi" element={<Transactions />} />
              <Route path="/hari-ini" element={<Today />} />
              <Route path="/budget" element={<Budget />} />
              <Route path="/laporan" element={<Reports />} />
              <Route path="/statistik" element={<Stats />} />
              <Route path="/aktivitas" element={<ActivityLog />} />
              <Route path="/pengaturan" element={<Settings />} />
              <Route path="/profil" element={<Profile />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          <TxFormSheet />
          <TxDetailSheet />
        </AppShell>
      ) : (
        <Routes>
          <Route path="*" element={<Onboarding />} />
        </Routes>
      )}
      <ConfirmHost />
      <Toaster />
    </BrowserRouter>
    </ErrorBoundary>
  );
}
