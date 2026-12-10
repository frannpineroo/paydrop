"use client";
import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { Badge, Empty, Notice } from "@/components/ui";
import { date, errorMessage, fee, money } from "@/lib/model";

export default function ArbiterPage() {
  const app = useApp();
  const disputes = app.contracts.flatMap((c) =>
    c.milestones.flatMap((m, index) =>
      m.status === "Disputed"
        ? [{ c, m, index, id: `${c.token}:${index}` }]
        : [],
    ),
  );
  const [selection, setSelection] = useState(""),
    [percent, setPercent] = useState(50),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  const selected = disputes.find((d) => d.id === selection) ?? disputes[0];
  const amount = BigInt(selected?.m.amount ?? "0"),
    disputeFee = selected ? fee(amount, selected.c.disputeFeeBps) : 0n;
  const distributable = amount - disputeFee,
    gross = (distributable * BigInt(percent)) / 100n;
  const normalFee = selected ? fee(gross, selected.c.feeBps) : 0n;
  const fmt = (n: bigint) =>
    `${money(n, selected?.c.asset.decimals)} ${selected?.c.currency ?? ""}`;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="inline-label">
            <Icon name="scale" size={16} />
            Panel de árbitros
          </span>
          <h1>Una solución para seguir.</h1>
          <p>
            Revisá la evidencia y definí un reparto con una justificación clara.
          </p>
        </div>
        <span className="threshold-label">
          <Icon name="shield" size={16} />
          Demo: 2 de 3 firmas
        </span>
      </div>
      {done && <Notice kind="success">{done}</Notice>}
      {!app.demo && (
        <Notice>
          La consulta de disputas y la recolección de firmas reales requieren el
          módulo PaydropContract y la configuración desplegada. No se aceptan
          CBOR ni firmas en esta versión de la interfaz.
        </Notice>
      )}
      {app.demo && app.demoRole !== "arbiter" && (
        <Notice>
          Para simular una resolución, seleccioná «Árbitro» en el selector de
          rol de la demo.
        </Notice>
      )}
      {disputes.length === 0 ? (
        <div className="panel">
          <Empty icon="scale" title="No hay disputas abiertas">
            <p>
              Los proyectos con una disputa aparecerán acá para revisar la
              evidencia y el reparto.
            </p>
            <Link className="button button-secondary" href="/">
              Ver contratos
            </Link>
          </Empty>
        </div>
      ) : (
        <div className="arbitration-layout">
          <section className="disputes-list">
            <h2>
              Disputas abiertas <span className="count">{disputes.length}</span>
            </h2>
            {disputes.map((d) => (
              <button
                key={d.id}
                className={`dispute-card panel ${d.id === selected?.id ? "selected" : ""}`}
                onClick={() => {
                  setSelection(d.id);
                  setNote("");
                  setPercent(50);
                  setError("");
                }}
              >
                <div>
                  <Badge status="Disputed" />
                  <Icon name="chevron" size={17} />
                </div>
                <h3>{d.c.title}</h3>
                <p>{d.m.title}</p>
                <strong>
                  {money(d.m.amount, d.c.asset.decimals)}{" "}
                  <small>{d.c.currency}</small>
                </strong>
                <small>Abierta el {date(d.m.at ?? app.now)}</small>
              </button>
            ))}
          </section>
          {selected && (
            <section className="panel resolution-panel">
              <div className="section-heading">
                <h2>Revisar el reparto</h2>
                <Link className="text-link" href={`/c/${selected.c.token}`}>
                  Ver contrato
                  <Icon name="external" size={14} />
                </Link>
              </div>
              <h3>{selected.m.title}</h3>
              <p className="muted">{selected.m.description}</p>
              <div className="dispute-reason">
                <strong>Motivo del cliente</strong>
                <p>{selected.m.reason || "Sin motivo adicional registrado."}</p>
              </div>
              <div className="split-header">
                <label htmlFor="split">
                  Reparto después de la comisión de arbitraje
                </label>
                <strong>
                  {percent}% / {100 - percent}%
                </strong>
              </div>
              <input
                id="split"
                className="split-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                value={percent}
                onChange={(e) => setPercent(Number(e.target.value))}
                aria-valuetext={`${percent}% al freelancer y ${100 - percent}% al cliente`}
              />
              <div className="split-labels">
                <span>Freelancer</span>
                <span>Cliente</span>
              </div>
              <div className="split-results">
                <div>
                  <span>Recibe el freelancer</span>
                  <strong>{fmt(gross - normalFee)}</strong>
                  <small>Después de comisión normal</small>
                </div>
                <div>
                  <span>Recibe el cliente</span>
                  <strong>{fmt(distributable - gross)}</strong>
                  <small>Sin comisión sobre el reembolso</small>
                </div>
              </div>
              <dl className="detail-list">
                <div>
                  <dt>
                    Comisión de arbitraje ({selected.c.disputeFeeBps / 100}%)
                  </dt>
                  <dd>{fmt(disputeFee)}</dd>
                </div>
                <div>
                  <dt>Comisión normal sobre el pago</dt>
                  <dd>{fmt(normalFee)}</dd>
                </div>
              </dl>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setError("");
                  try {
                    app.act(
                      selected.c.token,
                      "Resolve",
                      selected.index,
                      note,
                      percent,
                    );
                    setDone(
                      "Resolución simulada. El reparto se registró en la demo; no se enviaron fondos.",
                    );
                    setNote("");
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                }}
              >
                <label>
                  Justificación de la resolución
                  <textarea
                    required
                    maxLength={2000}
                    rows={4}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Explicá cómo la evidencia y el alcance acordado fundamentan este reparto."
                  />
                </label>
                {error && <Notice kind="warning">{error}</Notice>}
                <button
                  className="button button-primary full"
                  disabled={!app.demo || app.demoRole !== "arbiter"}
                  type="submit"
                >
                  <Icon name="scale" size={18} />
                  Simular resolución
                </button>
              </form>
              <div className="cosign-panel">
                <h3>Firmas del panel</h3>
                <p>
                  En la integración on-chain, el reparto se construye una sola
                  vez y se exporta como transacción parcialmente firmada. Cada
                  árbitro agrega su firma al mismo cuerpo.
                </p>
                <div className="action-buttons">
                  <button
                    className="button button-secondary"
                    disabled
                    title="Requiere los builders de escrow"
                  >
                    Exportar transacción
                  </button>
                  <button
                    className="button button-secondary"
                    disabled
                    title="Requiere los builders de escrow"
                  >
                    Importar firma
                  </button>
                </div>
                <small>
                  Pendiente de integración. La demo no genera firmas.
                </small>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
