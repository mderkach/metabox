import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from 'next-themes';
import { lazy, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { QueryClientInstance } from '@shared/api';
import { Toaster } from '@shared/ui';

import { APP_NS } from '../i18n';
import { AuthGate } from './AuthGate';

// The provider's own script never runs in a client-rendered panel; `index.html` has the working one.
// A data block type keeps React 19 from logging an error about a script tag on every start.
const THEME_SCRIPT_PROPS = { type: 'application/json' };

const Panel = lazy(async () => import('./Panel').then(({ Panel }) => ({ default: Panel })));

/** Called only after the panel was shown, so the router module is already loaded. */
function reloadRoutes() {
  void import('../router/Router').then(async ({ Router }) => Router.invalidate());
}

const THEME_COLOR = {
  dark: '#090a0d',
  light: '#f8f9fb',
} as const;

function ThemeColorSync() {
  const { resolvedTheme } = useTheme();

  useEffect(
    function syncThemeColor() {
      const color = resolvedTheme === 'light' ? THEME_COLOR.light : THEME_COLOR.dark;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
    },
    [resolvedTheme]
  );

  return null;
}

export function App() {
  const { t } = useTranslation(APP_NS);

  return (
    <ThemeProvider
      attribute='class'
      defaultTheme='dark'
      enableSystem
      disableTransitionOnChange
      scriptProps={THEME_SCRIPT_PROPS}
    >
      <ThemeColorSync />
      <QueryClientProvider client={QueryClientInstance}>
        <div className='h-svh overflow-clip'>
          <AuthGate onLogin={reloadRoutes}>
            <Suspense fallback={null}>
              <Panel />
            </Suspense>
          </AuthGate>
        </div>
        <Toaster
          position='bottom-right'
          offset={{ bottom: '4.5rem', right: '1.5rem' }}
          mobileOffset={{ bottom: '4.5rem' }}
          containerAriaLabel={t('toasts.label')}
        />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
