"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { Empty, Notice } from "@/components/ui";
import { ProposalMismatch } from "@/components/proposal-review";
import { sameWallet } from "@/lib/address";
import { decodeProposal, encodeProposal } from "@/lib/proposal";
import {
  DAY,
  date,
  errorMessage,
  money,
  shortAddress,
  total,
  type Proposal,
} from "@/lib/model";

export default function ProposalPage() {
  const app = useApp(),
    router = useRouter();
  const [proposal, setProposal] = useState<Proposal>(),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false),
    [agreed, setAgreed] = useState(false);
  const [existingToken, setExistingToken] = useState("");
  useEffect(() => {
    const read = () => {
      setError("");
      setAgreed(false);
      try {
        const p = decodeProposal(window.location.hash.slice(1));
        setProposal(p);
        app.setDemo(p.client.startsWith("demo:"));
      } catch (e) {
        setProposal(undefined);
        setError(errorMessage(e));
      }
      setLoaded(true);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  if (!loaded)
    return (
      <p role="status" className="loading">
        Leyendo propuesta…
      </p>
    );
  if (!proposal)
    return (
      <Empty title="No pudimos abrir esta propuesta">
        <p>{error}</p>
        <Link href="/new" className="button button-primary">
          Crear una propuesta
        </Link>
      </Empty>
    );
  const p = proposal,
    expired = p.milestones.some((m) => m.deadline <= app.now);
  const existing = app.contracts.find((c) => c.token === existingToken);
  const matches = app.contracts.filter(
    (c) => c.title === p.title && c.freelancer === p.freelancer,
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="inline-label">
            <Icon name="link" size={15} />
            Propuesta compartida
          </span>
          <h1>{p.title}</h1>
          <p>Revisá cada hito y los términos antes de proteger el pago.</p>
        </div>
      </div>
      <div className="form-layout">
        <div className="form-sections">
          <section className="panel parties-panel">
            <div>
              <span className="party-avatar">F</span>
              <div>
                <small>Freelancer</small>
                <strong className="address-text" title={p.freelancer}>
                  {shortAddress(p.freelancer)}
                </strong>
              </div>
            </div>
            <Icon name="arrow" />
            <div>
              <span className="party-avatar client-avatar">C</span>
              <div>
                <small>Cliente</small>
                <strong className="address-text" title={p.client}>
                  {shortAddress(p.client)}
                </strong>
              </div>
            </div>
          </section>
          <section className="panel form-panel">
            <h2>
              Un acuerdo, {p.milestones.length}{" "}
              {p.milestones.length === 1 ? "hito" : "hitos"}
            </h2>
            <div className="proposal-milestones">
              {p.milestones.map((m, i) => (
                <div key={i} className="proposal-milestone">
                  <span className="step-number">{i + 1}</span>
                  <div>
                    <h3>{m.title}</h3>
                    <p>{m.description || "Sin descripción adicional."}</p>
                    <small>
                      <Icon name="clock" size={14} />
                      Entrega hasta el {date(m.deadline)}
                    </small>
                  </div>
                  <strong>
                    {money(m.amount, p.asset.decimals)}
                    <small>{p.currency}</small>
                  </strong>
                </div>
              ))}
            </div>
          </section>
          <section className="panel form-panel">
            <h2>Las reglas, desde el primer día</h2>
            <ul className="terms-list">
              <li>
                <Icon name="shield" />
                <div>
                  <strong>Fondos protegidos antes de empezar</strong>
                  <p>
                    Depositás el total. El freelancer revisa y acepta. Hasta que
                    acepte, podés retirar el depósito.
                  </p>
                </div>
              </li>
              <li>
                <Icon name="clock" />
                <div>
                  <strong>
                    {p.reviewPeriod / DAY} días para revisar cada entrega
                  </strong>
                  <p>
                    Podés aprobar o abrir una disputa dentro del plazo. Después,
                    el freelancer puede reclamar el pago.
                  </p>
                </div>
              </li>
              <li>
                <Icon name="scale" />
                <div>
                  <strong>Una salida si hay desacuerdo</strong>
                  <p>
                    Los árbitros deciden el reparto. Si no resuelven dentro del
                    plazo fijado al crear el contrato, cualquiera de las partes
                    puede ejecutar el reparto 50/50.
                  </p>
                </div>
              </li>
            </ul>
          </section>
          {matches.length > 0 && (
            <section className="panel form-panel">
              <h2>
                {app.demo
                  ? "Comparar con un depósito de la demo"
                  : "Comparar con un contrato depositado"}
              </h2>
              <p className="muted">
                Antes de aceptar, verificá el acuerdo completo.
              </p>
              <label>
                Contrato depositado
                <select
                  value={existingToken}
                  onChange={(e) => setExistingToken(e.target.value)}
                >
                  <option value="">Elegí un contrato</option>
                  {matches.map((c) => (
                    <option key={c.token} value={c.token}>
                      {c.title} · {c.token.slice(-8)}
                    </option>
                  ))}
                </select>
              </label>
              <ProposalMismatch proposal={p} deposited={existing} />
            </section>
          )}
        </div>
        <aside className="panel proposal-summary">
          <span className="summary-icon">
            <Icon name="shield" size={25} />
          </span>
          <h2>Protegé este proyecto</h2>
          <p className="muted">Depósito total del acuerdo</p>
          <div className="summary-amount">
            {money(total(p), p.asset.decimals)}
            <span>{p.currency}</span>
          </div>
          <dl className="detail-list">
            <div>
              <dt>Hitos</dt>
              <dd>{p.milestones.length}</dd>
            </div>
            <div>
              <dt>Período de revisión</dt>
              <dd>{p.reviewPeriod / DAY} días</dd>
            </div>
            <div>
              <dt>{app.demo ? "Comisión demo" : "Comisión de Settings"}</dt>
              <dd>
                {app.demo
                  ? "1,5%"
                  : app.live.settings
                    ? `${Number(app.live.settings.feeBps) / 100}%`
                    : "Conectá tu wallet"}
              </dd>
            </div>
          </dl>
          <p className="small-note">
            Se descuenta de los pagos al freelancer. El min-ADA y los costos de
            red se agregarán al construir el depósito real.
          </p>
          {p.currency === "tUSD" && (
            <Notice>
              tUSD es un token de prueba sin valor real. Policy:{" "}
              <span className="address-text">{p.asset.policy}</span>
            </Notice>
          )}
          {expired && (
            <Notice kind="warning">
              Hay fechas de entrega vencidas. Pedí una propuesta actualizada.
            </Notice>
          )}
          {!app.demo && (
            <Notice>
              {app.live.ready
                ? `Depósito en ${app.config?.network}. Revisá los costos de red en la wallet antes de firmar.`
                : "Conectá la wallet del cliente para depositar en la red configurada."}
            </Notice>
          )}
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            Revisé el alcance, los montos y las fechas de los hitos.
          </label>
          {error && <Notice kind="warning">{error}</Notice>}
          <button
            className="button button-primary full"
            disabled={
              !agreed ||
              expired ||
              app.live.busy ||
              (!app.demo &&
                (!app.live.ready ||
                  !app.live.settings ||
                  !sameWallet(app.identity, p.client) ||
                  Boolean(app.live.settings?.pauseProtocol)))
            }
            onClick={async () => {
              try {
                if (app.demo) app.setDemoRole("client");
                const token = await app.deposit(p);
                router.push(`/c/${token}#${encodeProposal(p)}`);
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
          >
            <Icon name="wallet" size={17} />
            {app.demo ? "Simular depósito" : "Depositar y crear contrato"}
          </button>
          <p className="summary-footnote">
            {app.demo
              ? "No se solicitará una firma ni se moverán fondos."
              : "El depósito requiere una firma y costos de red."}
          </p>
        </aside>
      </div>
    </>
  );
}
