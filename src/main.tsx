import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, online, party, serverLink } from './api';
import { ApiProvider } from './api/context';
import { App } from './app/App';
import './index.css';
import { OnlineProvider } from './online/OnlineProvider';
import { PartyProvider } from './party/context';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApiProvider api={api}>
      <OnlineProvider api={online} link={serverLink}>
        <PartyProvider api={party}>
          <App />
        </PartyProvider>
      </OnlineProvider>
    </ApiProvider>
  </StrictMode>,
);
