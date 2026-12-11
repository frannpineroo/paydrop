"use client";
import { useEffect, useState } from "react";
import { useWallet, useWalletList } from "@meshsdk/react";
import { useApp } from "./providers";
import { Icon } from "./icons";
import { Modal, Notice } from "./ui";
import { errorMessage, shortAddress } from "@/lib/model";

export function WalletButton({
  label,
  className = "button button-wallet",
}: {
  label?: string;
  className?: string;
}) {
  const {
    connected,
    connecting,
    connect,
    disconnect,
    address,
    error: walletError,
  } = useWallet();
  const wallets = useWalletList();
  const { demo, identity } = useApp();
  const [open, setOpen] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (connected) setOpen(false);
  }, [connected]);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <Icon name="wallet" size={17} />
        <span>
          {connected
            ? demo
              ? "Wallet conectada"
              : shortAddress(identity || address)
            : (label ?? "Conectar wallet")}
        </span>
      </button>
      {open && (
        <Modal
          title={connected ? "Tu wallet" : "Conectá tu wallet"}
          onClose={() => setOpen(false)}
        >
          <p className="muted">
            Usá una wallet de Cardano en la red configurada. Las firmas siempre
            se confirman en tu wallet.
          </p>
          {connected ? (
            <>
              <p className="address-text">{identity || address}</p>
              <button
                type="button"
                className="button button-secondary full"
                onClick={() => {
                  disconnect();
                  setOpen(false);
                }}
              >
                Desconectar
              </button>
            </>
          ) : (
            <>
              <div className="wallet-list">
                {wallets.map((w) => (
                  <button
                    type="button"
                    key={w.id}
                    className="wallet-option"
                    disabled={connecting}
                    onClick={async () => {
                      try {
                        await connect(w.id, false);
                      } catch (e) {
                        setError(errorMessage(e));
                      }
                    }}
                  >
                    <span className="wallet-initial">{w.name.slice(0, 1)}</span>
                    {w.name}
                    <Icon name="chevron" size={18} />
                  </button>
                ))}
              </div>
              {wallets.length === 0 && (
                <Notice>
                  No detectamos wallets. Instalá Lace o Eternl, habilitá la
                  extensión en este sitio y volvé a abrir este diálogo.
                </Notice>
              )}
              {connecting && (
                <p role="status">Esperando autorización de la wallet…</p>
              )}
            </>
          )}
          {Boolean(error || walletError) && (
            <Notice kind="warning">{error || errorMessage(walletError)}</Notice>
          )}
        </Modal>
      )}
    </>
  );
}
