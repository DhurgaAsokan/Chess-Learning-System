/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { AuthProvider } from './context/AuthContext';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { PerformancePage } from './pages/PerformancePage';
import { PlayPage } from './pages/PlayPage';
import { TutorPage } from './pages/TutorPage';
import { WorkspacePage } from './pages/WorkspacePage';

function AppShell() {
  const location = useLocation();
  const isWorkspaceRoute =
    location.pathname.startsWith('/workspace') || location.pathname.startsWith('/learn');

  return (
    <div className="min-h-screen flex flex-col km-canvas-bg text-[#0B2545]">
      <Navbar />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/workspace" element={<WorkspacePage />} />
          <Route path="/learn" element={<WorkspacePage />} />
          <Route path="/play" element={<PlayPage />} />
          <Route path="/tutor" element={<TutorPage />} />
          <Route path="/performance" element={<PerformancePage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {!isWorkspaceRoute && <Footer />}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
