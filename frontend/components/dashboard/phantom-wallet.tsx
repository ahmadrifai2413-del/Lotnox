'use client';

import { useRef, useState } from 'react';
import { useDashboardWallet } from './phantom-context';
import { Icon } from '../icons';

export function PhantomWallet() {
  const dialog = useRef<HTMLDialogElement>(null);
  const { wallet, account, pending, error, compatible, connect, disconnect } = useDashboardWallet();
  const [showHelp, setShowHelp] = useState(false);
  const [copyResult, setCopyResult] = useState<{ address: string; message: string } | null>(null);
  const address = account?.address;
  const compactAddress = address ? `${address.slice(0, 4)}…${address.slice(-4)}` : null;

  function handleWalletClick() {
    if (account) {
      setCopyResult(null);
      dialog.current?.showModal();
    } else if (compatible) {
      setShowHelp(false);
      connect();
    } else {
      setShowHelp(true);
    }
  }

  async function copyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopyResult({ address, message: 'Address copied.' });
    } catch {
      setCopyResult({ address, message: 'Copy failed. Select the address and copy it manually.' });
    }
  }

  return (
    <div className="dashboard-wallet-control">
      <button className="button dashboard-primary dashboard-wallet-button" type="button" aria-haspopup={account ? 'dialog' : undefined}
        disabled={wallet === undefined || !!pending} onClick={handleWalletClick}>
        <Icon name="wallet" /> {compactAddress ?? (pending === 'connecting' ? 'Connecting…' : 'Connect wallet')}
      </button>
      <div className="dashboard-wallet-feedback" role="status">
        {pending === 'connecting' && 'Approve the connection in Phantom.'}
        {error && <span className="dashboard-wallet-error">{error}</span>}
        {account && !account.supportsDevnet && 'Devnet support is unavailable for this account.'}
        {showHelp && wallet === null && <>Phantom is required. <a href="https://phantom.com/download" target="_blank" rel="noreferrer">Get Phantom</a></>}
        {showHelp && wallet && !compatible && 'Update Phantom to use Solana Wallet Standard.'}
      </div>
      <dialog className="dashboard-wallet-dialog" ref={dialog} aria-labelledby="phantom-wallet-title">
        <header className="dashboard-panel-heading">
          <div><h2 id="phantom-wallet-title">Phantom wallet</h2><p>Solana Devnet</p></div>
          <button className="dashboard-close" type="button" aria-label="Close wallet dialog" onClick={() => dialog.current?.close()}>
            <Icon name="close" />
          </button>
        </header>
        <div className="dashboard-wallet-body">
          {address ? <>
            <p className="dashboard-wallet-address"><Icon name="wallet" /><code>{address}</code></p>
            <p role="status">{copyResult?.address === address ? copyResult.message : ''}</p>
            <div className="dashboard-wallet-actions">
              <button className="button dashboard-secondary" type="button" onClick={() => { dialog.current?.close(); void disconnect(); }}>Disconnect</button>
              <button className="button dashboard-primary" type="button" onClick={copyAddress}>Copy address</button>
            </div>
          </> : <p>Phantom disconnected.</p>}
        </div>
      </dialog>
    </div>
  );
}
