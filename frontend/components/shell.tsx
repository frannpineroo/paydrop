"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useNetwork, useWallet } from "@meshsdk/react";
import { useApp } from "./providers";
import { Icon, Logo } from "./icons";
import { Modal, Notice } from "./ui";
import { WalletButton } from "./wallet-button";

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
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
          {nav
            .filter(
              (n) =>
                n.href !== "/arbiter" ||
                demo ||
                live.arbiter ||
                path === "/arbiter",
            )
            .map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={`nav-link ${path === n.href || (n.href === "/" && path.startsWith("/c/")) ? "active" : ""}`}
                aria-current={path === n.href ? "page" : undefined}
                aria-label={n.text}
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
          {!demo && (
            <button
              className="text-button sidebar-demo"
              disabled={live.busy}
              onClick={() => {
                setDemo(true);
                router.push("/");
              }}
            >
              Explorar demo
            </button>
          )}
        </div>
      </aside>
      <div className="main-frame">
        <header className="topbar">
          <div className="topbar-context">
            <span className="breadcrumb-dot" />
            Paydrop <span className="breadcrumb-divider">/</span>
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
            <span
              className="network-pill"
              title={
                config?.network === "mainnet"
                  ? "Cardano mainnet"
                  : "Red de pruebas: los activos no tienen valor real"
              }
            >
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
          {demo && (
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
                  onClick={() => {
                    setDemo(false);
                    router.push("/");
                  }}
                >
                  {demo ? "Salir de demo" : "Explorar demo"}
                </button>
              </div>
            </div>
          )}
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
          {!demo && live.loading && path !== "/" && (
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
              No pudimos cargar la configuración del protocolo. La creación y el
              arbitraje están temporalmente suspendidos; las salidas de
              contratos existentes siguen disponibles.
            </Notice>
          )}
          {children}
        </main>
        <footer className="app-footer">
          <span>Hecho para trabajar con confianza.</span>
          <span>
            <Icon name="shield" size={13} />
            {config?.network === "mainnet"
              ? "Escrow por hitos en Cardano"
              : "Red de pruebas · Activos sin valor real"}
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
