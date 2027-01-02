import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { account, api, online, party, serverLink, watchNewPlayer } from './api';
import { ApiProvider } from './api/context';
import { App } from './app/App';
import './index.css';
import { AccountProvider } from './online/account';
import { OnlineProvider } from './online/OnlineProvider';
import { PartyProvider } from './party/context';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApiProvider api={api}>
      <OnlineProvider api={online} link={serverLink} watchNewPlayer={watchNewPlayer}>
        <AccountProvider api={account}>
          <PartyProvider api={party}>
            <App />
          </PartyProvider>
        </AccountProvider>
      </OnlineProvider>
    </ApiProvider>
  </StrictMode>,
);
