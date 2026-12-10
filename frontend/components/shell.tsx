"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useNetwork, useWallet, useWalletList } from "@meshsdk/react";
import { useApp } from "./providers";
import { Icon, Logo } from "./icons";
import { Modal, Notice } from "./ui";
import { errorMessage, shortAddress } from "@/lib/model";

function WalletButton() {
  const {
    connected,
    connecting,
    connect,
    disconnect,
    address,
    error: walletError,
  } = useWallet();
  const wallets = useWalletList();
  const { demo } = useApp();
  const [open, setOpen] = useState(false),
    [error, setError] = useState("");
  return (
    <>
      <button
        className="button button-wallet"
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
              : shortAddress(address)
            : "Conectar wallet"}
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
              <p className="address-text">{address}</p>
              <button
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
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { demo, setDemo, demoRole, setDemoRole, config, configError, live } =
    useApp();
  const { connected } = useWallet();
  const networkId = useNetwork();
  const [help, setHelp] = useState(false);
  const nav = [
    { href: "/", text: "Mis contratos", icon: "grid" },
    { href: "/new", text: "Nueva propuesta", icon: "plus" },
    { href: "/arbiter", text: "Arbitraje", icon: "scale" },
  ] as const;
  const networkWrong =
    connected &&
    networkId !== undefined &&
    config &&
    networkId !== (config.network === "mainnet" ? 1 : 0);
  return (
    <div className="app-frame">
      <a className="skip-link" href="#main">
        Ir al contenido
      </a>
      <aside className="sidebar">
        <Link href="/" className="logo-link" aria-label="Paydrop, inicio">
          <Logo />
        </Link>
        <div className="workspace-label">
          <span className="workspace-avatar">P</span>
          <span>
            Tu espacio de trabajo<small>Pagos sin fronteras</small>
          </span>
        </div>
        <nav aria-label="Principal">
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`nav-link ${path === n.href || (n.href === "/" && path.startsWith("/c/")) ? "active" : ""}`}
              aria-current={path === n.href ? "page" : undefined}
            >
              <Icon name={n.icon} />
              <span>{n.text}</span>
              {n.href === "/new" && <span className="nav-plus">+</span>}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="small-shield">
              <Icon name="shield" size={23} />
            </span>
            <h3>Tu talento cruza fronteras.</h3>
            <p>
              Tu pago también debería hacerlo. Acordá, entregá y cobrá con
              reglas claras.
            </p>
            <button onClick={() => setHelp(true)}>
              Cómo funciona <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="chain-signature">
            <span className="cardano-mark" aria-hidden="true">
              ⠿
            </span>
            Construido sobre Cardano
          </div>
        </div>
      </aside>
      <div className="main-frame">
        <header className="topbar">
          <div className="topbar-context">
            <span className="breadcrumb-dot" />
            Workspace <span className="breadcrumb-divider">/</span>
            <strong>
              {path === "/new"
                ? "Nueva propuesta"
                : path === "/arbiter"
                  ? "Arbitraje"
                  : path === "/p"
                    ? "Revisar propuesta"
                    : path.startsWith("/c/")
                      ? "Contrato"
                      : "Mis contratos"}
            </strong>
          </div>
          <div className="topbar-actions">
            <span className="network-pill">
              <span />
              {demo
                ? "Demo local"
                : config
                  ? config.local
                    ? "Devnet"
                    : config.network
                  : "Red sin verificar"}
            </span>
            <WalletButton />
          </div>
        </header>
        <main id="main" className="main-content">
          <div className="demo-bar">
            <span>
              <span className={`demo-indicator ${demo ? "on" : ""}`} />
              {demo
                ? "Estás explorando una demo. Los fondos y las acciones son simulados."
                : `Red real: ${config?.local ? "devnet" : (config?.network ?? "sin verificar")}. Las acciones requieren una firma en tu wallet.`}
            </span>
            <div>
              {demo && (
                <label className="role-select">
                  Ver como
                  <select
                    value={demoRole}
                    onChange={(e) =>
                      setDemoRole(e.target.value as typeof demoRole)
                    }
                    aria-label="Rol en la demo"
                  >
                    <option value="freelancer">Freelancer</option>
                    <option value="client">Cliente</option>
                    <option value="arbiter">Árbitro</option>
                  </select>
                </label>
              )}
              <button
                className="text-button"
                disabled={live.busy}
                onClick={() => setDemo(!demo)}
              >
                {demo ? "Salir de demo" : "Explorar demo"}
              </button>
            </div>
          </div>
          {networkWrong && (
            <Notice kind="warning">
              La red de tu wallet no coincide. Cambiala a {config?.network}.
              Preview y preprod comparten network ID: verificá también la
              selección en tu wallet.
            </Notice>
          )}
          {configError && (
            <Notice kind="warning">
              No pudimos leer la configuración de red. Las operaciones reales no
              están disponibles.
            </Notice>
          )}
          {!demo && config?.unavailable && (
            <Notice kind="warning">{config.unavailable}</Notice>
          )}
          {!demo && live.loading && (
            <Notice>Consultando contratos y Settings…</Notice>
          )}
          {!demo && live.error && (
            <Notice kind="warning">
              {live.error}
              <button
                className="text-button"
                disabled={live.busy}
                onClick={() => void live.refresh()}
              >
                Actualizar estado
              </button>
            </Notice>
          )}
          {!demo && live.progress && <Notice>{live.progress}</Notice>}
          {!demo && live.ready && !live.settings && (
            <Notice>
              No se pudo leer Settings. Podés usar las salidas que no requieren
              esa configuración; la creación y el arbitraje no están
              disponibles.
            </Notice>
          )}
          {children}
        </main>
        <footer className="app-footer">
          <span>Hecho para trabajar con confianza.</span>
          <span>
            <Icon name="shield" size={13} /> Escrow por hitos en Cardano
          </span>
        </footer>
      </div>
      {help && (
        <Modal title="Del acuerdo al pago" onClose={() => setHelp(false)}>
          <ol className="how-list">
            <li>
              <strong>Acordá los hitos.</strong> El freelancer comparte una
              propuesta por link.
            </li>
            <li>
              <strong>Protegé el pago.</strong> El cliente deposita; el
              freelancer revisa y acepta.
            </li>
            <li>
              <strong>Entregá y cobrá.</strong> El cliente aprueba o disputa. Si
              vence la revisión, el freelancer puede reclamar.
            </li>
            <li>
              <strong>Siempre hay una salida.</strong> Los hitos vencidos se
              reembolsan. Las disputas tienen arbitraje y un reparto 50/50 tras
              el plazo.
            </li>
          </ol>
          <Notice>
            La comisión normal se descuenta del pago al freelancer. Los
            reembolsos no pagan comisión.
          </Notice>
        </Modal>
      )}
    </div>
  );
}
