"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { Badge, Empty, CopyButton, Notice } from "@/components/ui";
import { decodeProposal, proposalMatches } from "@/lib/proposal";
import { ProposalMismatch } from "@/components/proposal-review";
import type { Proposal } from "@/lib/model";
import { MilestoneList } from "@/components/milestones";
import {
  DAY,
  FINAL,
  actionText,
  date,
  money,
  shortAddress,
  total,
  type Action,
} from "@/lib/model";

export default function ContractPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params),
    app = useApp();
  const [tab, setTab] = useState("milestones");
  const [original, setOriginal] = useState<Proposal>(),
    [originalError, setOriginalError] = useState("");
  const [share, setShare] = useState("");
  const {
    setDemo,
    live: { watch },
  } = app;
  useEffect(() => {
    setDemo(token.startsWith("demo-"));
  }, [token, setDemo]);
  useEffect(() => {
    if (!token.startsWith("demo-")) watch(token);
  }, [token, watch]);
  useEffect(() => {
    const read = () => {
      setOriginal(undefined);
      setOriginalError("");
      if (window.location.hash)
        try {
          setOriginal(decodeProposal(window.location.hash.slice(1)));
        } catch {
          setOriginalError(
            "El link incluye una propuesta inválida. Revisá los términos antes de aceptar.",
          );
        }
      setShare(window.location.href);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [token]);
  const c = app.contracts.find((c) => c.token === token);
  if (
    !app.loaded ||
    (!app.demo && app.live.pendingTokens.includes(token) && !c)
  )
    return (
      <p className="loading" role="status">
        Cargando contrato confirmado en la red…
      </p>
    );
  if (!c)
    return (
      <Empty
        title={
          app.demo
            ? "No encontramos este contrato en tu demo"
            : "Contrato no encontrado"
        }
      >
        <p>
          {app.demo
            ? "Los contratos de demostración se guardan sólo en este navegador."
            : "Conectá tu wallet para consultar el contrato. Si acabás de enviar una transacción, esperá la confirmación de red."}
        </p>
        <Link href="/" className="button button-primary">
          Volver a mis contratos
        </Link>
      </Empty>
    );
  const completed = c.milestones.filter((m) => FINAL.includes(m.status)).length;
  const locked = c.milestones.reduce(
    (s, m) =>
      s + (FINAL.includes(m.status) || c.closed ? 0n : BigInt(m.amount)),
    0n,
  );
  const role = app.roleFor(c),
    roleLabel = {
      freelancer: "Freelancer",
      client: "Cliente",
      arbiter: "Árbitro",
      visitor: "Visitante",
    }[role];
  return (
    <>
      <Link href="/" className="back-link">
        Mis contratos / Detalle del acuerdo
      </Link>
      <div className="page-heading contract-page-heading">
        <div>
          <div className="contract-heading-meta">
            <Badge
              status={
                c.closed
                  ? "closed"
                  : !c.accepted
                    ? "waiting"
                    : c.milestones.some((m) => m.status === "Disputed")
                      ? "Disputed"
                      : "Pending"
              }
            >
              {c.closed
                ? "Cerrado"
                : c.accepted
                  ? "Contrato en curso"
                  : "Por aceptar"}
            </Badge>
            <span>Tu rol: {roleLabel}</span>
          </div>
          <h1>{c.title}</h1>
          <p>Cada entrega tiene su lugar. Cada pago, sus reglas.</p>
        </div>
      </div>
      <div className="contract-overview panel">
        <div>
          <span>Valor del acuerdo</span>
          <strong>
            {money(total(c), c.asset.decimals)} <small>{c.currency}</small>
          </strong>
        </div>
        <div>
          <span>Fondos protegidos</span>
          <strong>
            {money(locked, c.asset.decimals)} <small>{c.currency}</small>
          </strong>
        </div>
        <div>
          <span>Avance del proyecto</span>
          <strong>
            {completed}
            <small> / {c.milestones.length} hitos</small>
          </strong>
        </div>
        <div
          className="progress-circle"
          style={
            {
              "--progress": `${(completed / c.milestones.length) * 100}%`,
            } as React.CSSProperties
          }
        >
          <span>{Math.round((completed / c.milestones.length) * 100)}%</span>
        </div>
      </div>
      <div className="detail-layout">
        <section className="panel milestones-panel">
          <div className="tabs">
            <button
              className={tab === "milestones" ? "selected" : ""}
              aria-pressed={tab === "milestones"}
              onClick={() => setTab("milestones")}
            >
              Hitos del proyecto
            </button>
            <button
              className={tab === "history" ? "selected" : ""}
              aria-pressed={tab === "history"}
              onClick={() => setTab("history")}
            >
              Actividad <span>{c.history.length}</span>
            </button>
          </div>
          {tab === "milestones" ? (
            <>
              {c.metadataWarning && (
                <Notice kind="warning">{c.metadataWarning}</Notice>
              )}
              {originalError && <Notice kind="warning">{originalError}</Notice>}
              {original && (
                <ProposalMismatch proposal={original} deposited={c} />
              )}
              <MilestoneList
                contract={c}
                acceptanceBlocked={Boolean(
                  originalError || (original && !proposalMatches(original, c)),
                )}
              />
            </>
          ) : (
            <ol className="activity-list">
              {c.history.map((h, i) => (
                <li key={`${h.time}-${i}`}>
                  <span className="activity-node">
                    <Icon name="check" size={14} />
                  </span>
                  <div>
                    <strong>
                      {actionText[h.action as Action] ?? h.action}
                    </strong>
                    <p>{h.note}</p>
                    {h.txHash && (
                      <code className="address-text">{h.txHash}</code>
                    )}
                    <time dateTime={new Date(h.time).toISOString()}>
                      {date(h.time)}
                    </time>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
        <aside className="detail-sidebar">
          <section className="panel agreement-panel">
            <h2>El acuerdo</h2>
            <dl className="detail-list">
              <div>
                <dt>Cliente</dt>
                <dd className="address-text" title={c.client}>
                  {shortAddress(c.client)}
                </dd>
              </div>
              <div>
                <dt>Freelancer</dt>
                <dd className="address-text" title={c.freelancer}>
                  {shortAddress(c.freelancer)}
                </dd>
              </div>
              <div>
                <dt>Revisión de entrega</dt>
                <dd>{c.reviewPeriod / DAY} días</dd>
              </div>
              <div>
                <dt>Comisión</dt>
                <dd>{c.feeBps / 100}%</dd>
              </div>
              <div>
                <dt>Comisión de arbitraje</dt>
                <dd>{c.disputeFeeBps / 100}%</dd>
              </div>
              <div>
                <dt>Plazo de arbitraje</dt>
                <dd>{c.disputeTimeout / DAY} días</dd>
              </div>
            </dl>
            <div className="contract-token">
              {share && <CopyButton value={share} label="Compartir contrato" />}
              <details className="contract-details">
                <summary>Datos del contrato</summary>
                <small>Identificador</small>
                <code>{c.token}</code>
                <CopyButton value={c.token} label="Copiar identificador" />
                {c.feeAddress && (
                  <>
                    <small>Destino de comisiones fijado al crear</small>
                    <code>{c.feeAddress}</code>
                  </>
                )}
              </details>
            </div>
          </section>
          <div className="protection-note">
            <Icon name="shield" size={24} />
            <h3>El pago sigue tus reglas.</h3>
            <p>
              Las comisiones se fijaron al depositar. No cambian durante el
              contrato. Los reembolsos al cliente no pagan comisión.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
