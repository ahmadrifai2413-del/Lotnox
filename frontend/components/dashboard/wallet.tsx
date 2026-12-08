'use client';

import type { RefObject } from 'react';
import { demoWallet } from '../../mocks/dashboard';
import { Icon } from '../icons';

export function DashboardWallet({ connected, onChange, dialog }: {
  connected: boolean;
  onChange: (connected: boolean) => void;
  dialog: RefObject<HTMLDialogElement | null>;
}) {
  return (
    <>
      <button className="button dashboard-primary dashboard-wallet-button" type="button" aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        <Icon name="wallet" /> {connected ? 'Demo wallet' : 'Connect wallet'}
      </button>
      <span className="sr-only" role="status">{connected ? 'Demo wallet connected.' : 'Demo wallet disconnected.'}</span>
      <dialog className="dashboard-wallet-dialog" ref={dialog} aria-labelledby="dashboard-wallet-title">
        <header className="dashboard-panel-heading">
          <div><h2 id="dashboard-wallet-title">Demo wallet</h2><p>Use a simulated account to preview the dashboard.</p></div>
          <button className="dashboard-close" type="button" aria-label="Close wallet dialog" onClick={() => dialog.current?.close()}>
            <Icon name="close" />
          </button>
        </header>
        <p className="dashboard-wallet-address"><Icon name="wallet" /><code>{demoWallet}</code></p>
        <form method="dialog">
          <button className="button dashboard-primary" type="submit" onClick={() => onChange(!connected)}>
            {connected ? 'Disconnect' : 'Connect demo wallet'}
          </button>
        </form>
      </dialog>
    </>
  );
}
