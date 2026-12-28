import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import { enforceCanonicalSchoolCacheRepair, getActiveSchool } from './utils/schoolConfig';
import 'lenis/dist/lenis.css';
import 'aos/dist/aos.css';
import './index.css';

// Enforce canonical school identity (SMP N 2 Susukan • NPSN 20320262) before first paint
enforceCanonicalSchoolCacheRepair();
getActiveSchool();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
