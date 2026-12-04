import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/viz.css';
import './styles/global.css';
import './styles/motion.css';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider.tsx';
import { initTheme } from './state/theme.ts';

initTheme();

const root = document.getElementById('root');
if (!root) throw new Error('#root missing in index.html');

createRoot(root).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);
