"use client";

import { useRef, useState } from "react";
import { Wallet, X } from "lucide-react";
import type { Mode } from "@/lib/api/contract";

export function DemoWallet({ mode }: { mode: Mode }) {
  const [connected, setConnected] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const open = () => modal.current?.showModal();
  const close = () => modal.current?.close();

  return (
    <>
      <button className="wallet-button" type="button" ref={trigger} onClick={open} disabled={mode === "devnet"}>
        <Wallet size={17} aria-hidden="true" />
        {connected ? "Demo wallet" : mode === "mock" ? "Connect demo wallet" : "Wallet unavailable"}
      </button>
      <dialog className="wallet-dialog" ref={modal} aria-labelledby="wallet-title" onClose={() => trigger.current?.focus()}>
        <div className="wallet-dialog-head">
          <h2 id="wallet-title">{connected ? "Demo wallet connected" : "Connect demo wallet"}</h2>
          <button type="button" className="icon-button" onClick={close} aria-label="Close wallet dialog"><X size={21} /></button>
        </div>
        <p>This wallet is simulated for the demo. The calculator is available with or without it.</p>
        <button type="button" className="primary-button" onClick={() => { setConnected(!connected); close(); }}>
          {connected ? "Disconnect demo wallet" : "Connect simulation wallet"}
        </button>
      </dialog>
      <span className="sr-only" role="status">{connected ? "Demo wallet connected." : "Demo wallet disconnected."}</span>
    </>
  );
}
