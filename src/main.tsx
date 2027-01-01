import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import { ApiProvider } from './api/context';
import { App } from './app/App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApiProvider api={api}>
      <App />
    </ApiProvider>
  </StrictMode>,
);
