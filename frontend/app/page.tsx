"use client";
import Link from "next/link";
import { useState } from "react";
import { useWallet } from "@meshsdk/react";
import { useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { ContractCard } from "@/components/contract-card";
import { Empty } from "@/components/ui";
import { FINAL, money, type Contract } from "@/lib/model";
import { Welcome } from "@/components/welcome";
import { OpenProposalButton } from "@/components/open-proposal";

function Amounts({
  contracts,
  mode,
}: {
  contracts: Contract[];
  mode: "locked" | "paid";
}) {
  if (
    mode === "paid" &&
    contracts.some((c) =>
      c.milestones.some((m) => m.status === "Resolved" && !m.freelancerPayout),
    )
  )
    return (
      <span>
        — <small>Ver actividad</small>
      </span>
    );
  const groups = new Map<
    string,
    { currency: string; decimals: number; value: bigint }
  >();
  for (const c of contracts) {
    const key = `${c.asset.policy}.${c.asset.name}.${c.asset.decimals}`;
    const group = groups.get(key) ?? {
      currency: c.currency,
      decimals: c.asset.decimals,
      value: 0n,
    };
    group.value += c.milestones.reduce(
      (s, m) =>
        s +
        (mode === "locked"
          ? FINAL.includes(m.status) || c.closed
            ? 0n
            : BigInt(m.amount)
          : BigInt(m.freelancerPayout ?? "0")),
      0n,
    );
    groups.set(key, group);
  }
  return (
    <>
      {groups.size === 0 ? (
        <span>
          0 <small>ADA</small>
        </span>
      ) : (
        Array.from(groups.entries()).map(([key, g]) => (
          <span key={key}>
            {money(g.value, g.decimals)} <small>{g.currency}</small>
          </span>
        ))
      )}
    </>
  );
}
export default function Dashboard() {
  const { connected } = useWallet();
  const {
    contracts: allContracts,
    loaded,
    demo,
    reset,
    setDemo,
    demoRole,
    live,
  } = useApp();
  const contracts = demo
    ? allContracts
    : allContracts.filter((c) => live.partyRole(c) !== "visitor");
  const [tab, setTab] = useState("all"),
    [search, setSearch] = useState("");
  const filtered = contracts.filter(
    (c) =>
      (tab === "all" || (tab === "active" ? !c.closed : c.closed)) &&
      c.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  const review = contracts.reduce(
    (s, c) => s + c.milestones.filter((m) => m.status === "Delivered").length,
    0,
  );
  if (!demo && !connected) return <Welcome />;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Mis contratos</h1>
          <p>
            {demo
              ? "Un recorrido de ejemplo por los estados de un acuerdo."
              : "El estado de tus proyectos y el próximo paso para cada pago."}
          </p>
        </div>
        <div className="page-actions">
          <OpenProposalButton />
          <Link href="/new" className="button button-primary">
            <Icon name="plus" size={18} />
            Nueva propuesta
          </Link>
        </div>
      </div>
      {!demo && live.ready && (
        <div className="dashboard-sync">
          <span>
            <span className="status-dot" />
            {live.loading
              ? "Actualizando contratos…"
              : "Los cambios se muestran al confirmarse en la red."}
          </span>
          <button
            className="text-button"
            disabled={live.busy}
            onClick={() => void live.refresh()}
          >
            Actualizar
          </button>
        </div>
      )}
      {loaded && !live.error && (
        <section className="stats-grid" aria-label="Resumen de contratos">
          <div className="stat stat-primary">
            <div className="stat-heading">
              <span>Fondos protegidos</span>
              <Icon name="shield" size={21} />
            </div>
            <strong>
              <Amounts contracts={contracts} mode="locked" />
            </strong>
            <p>Reservados para tus próximos hitos</p>
            <span className="stat-orbit" aria-hidden="true" />
          </div>
          <div className="stat">
            <div className="stat-heading">
              <span>Pagos al freelancer</span>
              <span className="stat-icon mint">
                <Icon name="check" size={18} />
              </span>
            </div>
            <strong>
              <Amounts contracts={contracts} mode="paid" />
            </strong>
            <p>Después de la comisión del protocolo</p>
          </div>
          <div className="stat">
            <div className="stat-heading">
              <span>Hitos en revisión</span>
              <span className="stat-icon peach">
                <Icon name="clock" size={18} />
              </span>
            </div>
            <strong>
              {review.toString().padStart(2, "0")}
              <small> {review === 1 ? "hito" : "hitos"}</small>
            </strong>
            <p>
              {demoRole === "client"
                ? "Listos para que revises la entrega"
                : "Un paso más cerca de tu próximo pago"}
            </p>
          </div>
        </section>
      )}
      <div className="dashboard-columns">
        <section className="contracts-section">
          <div className="section-heading">
            <h2>
              Todos tus acuerdos{" "}
              <span className="count">{contracts.length}</span>
            </h2>
            <label className="search-field">
              <Icon name="search" size={17} />
              <input
                aria-label="Buscar contratos"
                placeholder="Buscar contrato"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>
          <div className="tabs" aria-label="Filtrar contratos">
            {[
              ["all", "Todos"],
              ["active", "En curso"],
              ["closed", "Cerrados"],
            ].map(([value, text]) => (
              <button
                key={value}
                aria-pressed={tab === value}
                className={tab === value ? "selected" : ""}
                onClick={() => setTab(value)}
              >
                {text}
                {value === "all" && <span>{contracts.length}</span>}
              </button>
            ))}
          </div>
          {!loaded ? (
            <p className="loading" role="status">
              Cargando tus contratos…
            </p>
          ) : filtered.length > 0 ? (
            <div className="contract-grid">
              {filtered.map((c) => (
                <ContractCard key={c.token} contract={c} />
              ))}
              <Link className="new-contract-card" href="/new">
                <span>
                  <Icon name="plus" size={24} />
                </span>
                <h3>¿Un nuevo proyecto?</h3>
                <p>Empezá con un acuerdo claro.</p>
              </Link>
            </div>
          ) : (
            <Empty
              title={
                search
                  ? "No encontramos ese contrato"
                  : "Tu próximo proyecto empieza acá"
              }
              icon={search ? "search" : "file"}
            >
              <p>
                {search
                  ? "Probá otro nombre o cambiá el filtro."
                  : "Creá una propuesta con los hitos y compartila con tu cliente."}
              </p>
              <Link href="/new" className="button button-primary">
                Crear propuesta
              </Link>
              {!demo && (
                <button className="text-button" onClick={() => setDemo(true)}>
                  Explorar con contratos de ejemplo
                </button>
              )}
            </Empty>
          )}
        </section>
        <aside className="dashboard-aside">
          <div className="guide-panel">
            <span className="guide-icon">
              <Icon name="shield" size={26} />
            </span>
            <h2>
              Menos confianza ciega.
              <br />
              Más acuerdos claros.
            </h2>
            <p>
              El pago queda protegido desde el primer día. Vos te enfocás en
              hacer un gran trabajo.
            </p>
            <ol className="mini-steps">
              <li>
                <span>1</span>
                <div>
                  <strong>Acordá los hitos</strong>
                  <p>Un alcance y un monto para cada entrega.</p>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <strong>Protegé el pago</strong>
                  <p>Tu cliente deposita antes de empezar.</p>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <strong>Entregá y cobrá</strong>
                  <p>El pago se libera al aprobar cada hito.</p>
                </div>
              </li>
            </ol>
            <Link href="/new" className="guide-cta">
              Crear mi primera propuesta
              <Icon name="arrow" size={17} />
            </Link>
          </div>
          <div className="quiet-note">
            <Icon name="globe" size={20} />
            <p>
              Desde donde estés.
              <br />
              <strong>Para quien quieras trabajar.</strong>
            </p>
          </div>
          {demo && (
            <button className="text-button reset-demo" onClick={reset}>
              Restablecer datos de ejemplo
            </button>
          )}
        </aside>
      </div>
    </>
  );
}
