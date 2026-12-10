"use client";
import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { Badge, CopyButton, Empty, Notice } from "@/components/ui";
import { date, errorMessage, fee, money, shortAddress } from "@/lib/model";

export default function ArbiterPage() {
  const app = useApp();
  const disputes = app.contracts.flatMap((c) =>
    c.milestones.flatMap((m, index) =>
      m.status === "Disputed" && !c.closed
        ? [{ c, m, index, id: `${c.token}:${index}` }]
        : [],
    ),
  );
  const [selection, setSelection] = useState(""),
    [percent, setPercent] = useState(50),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  const [signers, setSigners] = useState<string[] | null>(null),
    [incoming, setIncoming] = useState(""),
    [reviewed, setReviewed] = useState(false);
  const selected = disputes.find((d) => d.id === selection) ?? disputes[0];
  const amount = BigInt(selected?.m.amount ?? "0"),
    disputeFee = selected ? fee(amount, selected.c.disputeFeeBps) : 0n;
  const gross = ((amount - disputeFee) * BigInt(percent)) / 100n,
    normalFee = selected ? fee(gross, selected.c.feeBps) : 0n;
  const fmt = (n: bigint) =>
    `${money(n, selected?.c.asset.decimals)} ${selected?.c.currency ?? ""}`;
  const panel = app.live.settings,
    threshold = Number(panel?.arbiterThreshold ?? 0);
  const candidates = panel?.arbiters ?? [];
  const chosen =
    signers ??
    [app.live.key, ...candidates.filter((h) => h !== app.live.key)]
      .filter((h): h is string => Boolean(h))
      .slice(0, threshold);
  const resolution = app.live.resolution;
  async function attempt(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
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
          {app.demo
            ? "Demo: 2 de 3 firmas"
            : panel
              ? `${threshold} de ${candidates.length} firmas`
              : "Panel no disponible"}
        </span>
      </div>
      {done && <Notice kind="success">{done}</Notice>}
      {error && <Notice kind="warning">{error}</Notice>}
      {app.demo && app.demoRole !== "arbiter" && (
        <Notice>Seleccioná «Árbitro» para simular una resolución.</Notice>
      )}
      {!app.demo && !app.live.arbiter && (
        <Notice>
          Conectá una wallet del panel de árbitros de Settings para resolver
          disputas.
        </Notice>
      )}
      {disputes.length === 0 ? (
        <section className="panel">
          <Empty
            icon="scale"
            title={
              app.live.loading
                ? "Consultando disputas…"
                : "No hay disputas abiertas"
            }
          >
            <p>Las disputas del despliegue actual aparecerán acá.</p>
            <Link className="button button-secondary" href="/">
              Ver contratos
            </Link>
          </Empty>
        </section>
      ) : resolution ? (
        <Notice>
          Hay una resolución preparada. Revisá el cuerpo y sus firmas en el
          panel inferior.{" "}
          <Link className="text-link" href={`/c/${resolution.package.token}`}>
            Ver el contrato de la resolución
          </Link>
        </Notice>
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
                disabled={app.live.busy || Boolean(resolution)}
                onClick={() => {
                  setSelection(d.id);
                  setPercent(50);
                  setNote("");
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
                <p>
                  {selected.m.reason ||
                    "No hay motivo disponible en la metadata."}
                </p>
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
                disabled={Boolean(resolution) || app.live.busy}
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
                  <strong>{fmt(amount - disputeFee - gross)}</strong>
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
                onSubmit={async (e) => {
                  e.preventDefault();
                  await attempt(async () => {
                    if (app.demo) {
                      await app.act(
                        selected.c.token,
                        "Resolve",
                        selected.index,
                        note,
                        percent,
                      );
                      setDone("Resolución simulada. No se enviaron fondos.");
                      setNote("");
                    } else {
                      await app.live.prepareResolution(
                        selected.c.token,
                        selected.index,
                        percent,
                        note,
                        chosen,
                      );
                      setReviewed(false);
                    }
                  });
                }}
              >
                <label>
                  Justificación de la resolución
                  <textarea
                    required
                    maxLength={2000}
                    rows={4}
                    value={note}
                    disabled={Boolean(resolution) || app.live.busy}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Fundamentá el reparto con la evidencia y el alcance acordado."
                  />
                </label>
                {!app.demo && (
                  <fieldset className="signer-selection">
                    <legend>Árbitros que firmarán esta resolución</legend>
                    {candidates.map((hash) => (
                      <label className="checkbox-label" key={hash}>
                        <input
                          type="checkbox"
                          checked={chosen.includes(hash)}
                          disabled={Boolean(resolution) || app.live.busy}
                          onChange={(e) =>
                            setSigners(
                              e.target.checked
                                ? [...chosen, hash]
                                : chosen.filter((h) => h !== hash),
                            )
                          }
                        />
                        <span className="address-text" title={hash}>
                          {shortAddress(hash)}
                          {hash === app.live.key ? " (tu wallet)" : ""}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
                <button
                  className="button button-primary full"
                  disabled={
                    app.demo
                      ? app.demoRole !== "arbiter"
                      : !app.live.arbiter ||
                        app.live.busy ||
                        Boolean(resolution) ||
                        chosen.length < threshold
                  }
                  type="submit"
                >
                  <Icon name="scale" size={18} />
                  {app.demo
                    ? "Simular resolución"
                    : "Construir resolución sin firmar"}
                </button>
              </form>
            </section>
          )}
        </div>
      )}
      {!app.demo && (
        <section className="panel resolution-panel cosign-workspace">
          <h2>Compartir firmas del panel</h2>
          <p className="muted">
            Se firma siempre el mismo cuerpo. Copiá el paquete para el siguiente
            árbitro e importá el que te devuelva con su firma.
          </p>
          <label>
            Paquete recibido
            <textarea
              rows={4}
              maxLength={150000}
              value={incoming}
              onChange={(e) => setIncoming(e.target.value)}
              placeholder="Pegá el paquete JSON de resolución con su CBOR."
            />
          </label>
          <button
            className="button button-secondary"
            disabled={!app.live.arbiter || app.live.busy || !incoming.trim()}
            onClick={() =>
              void attempt(async () => {
                await app.live.importResolution(incoming);
                setReviewed(false);
                setIncoming("");
              })
            }
          >
            Importar y revisar paquete
          </button>
          {resolution && (
            <>
              <Notice>
                Contrato:{" "}
                <code className="address-text">{resolution.package.token}</code>
                <br />
                Hito {resolution.package.index + 1}. Importe al freelancer antes
                de comisión: {resolution.package.toFreelancer} unidades mínimas.
                <br />
                Justificación: {resolution.package.note}
              </Notice>
              <dl className="detail-list">
                <div>
                  <dt>Hash del cuerpo</dt>
                  <dd className="address-text">{resolution.hash}</dd>
                </div>
                <div>
                  <dt>Costo de red</dt>
                  <dd>{money(resolution.fee, 6)} ADA</dd>
                </div>
                <div>
                  <dt>Firmas recogidas</dt>
                  <dd>{resolution.signed}</dd>
                </div>
                <div>
                  <dt>Firmas faltantes</dt>
                  <dd>{resolution.missing.length}</dd>
                </div>
                {resolution.expires && (
                  <div>
                    <dt>Vigente hasta</dt>
                    <dd>
                      {new Date(resolution.expires).toLocaleString("es-AR")}
                    </dd>
                  </div>
                )}
              </dl>
              <details className="transaction-outputs">
                <summary>Revisar todos los destinos y montos</summary>
                {resolution.outputs.map((out, i) => (
                  <div key={i}>
                    <strong className="address-text">{out.address}</strong>
                    {Object.entries(out.value).map(([unit, quantity]) => (
                      <p className="address-text" key={unit}>
                        {unit === "lovelace"
                          ? `${money(quantity, 6)} ADA`
                          : `${quantity} unidades de ${unit}`}
                      </p>
                    ))}
                  </div>
                ))}
              </details>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                Revisé el contrato, el reparto, los destinos y el costo de red
                de este cuerpo.
              </label>
              <div className="action-buttons">
                <button
                  className="button button-primary"
                  disabled={!reviewed || app.live.busy}
                  onClick={() => void attempt(() => app.live.signResolution())}
                >
                  Agregar mi firma
                </button>
                <button
                  className="button button-primary"
                  disabled={
                    !reviewed || app.live.busy || resolution.missing.length > 0
                  }
                  onClick={() =>
                    void attempt(() => app.live.submitResolution())
                  }
                >
                  Enviar resolución firmada
                </button>
                <button
                  className="button button-secondary"
                  disabled={app.live.busy}
                  onClick={() => {
                    app.live.clearResolution();
                    setReviewed(false);
                  }}
                >
                  Descartar paquete local
                </button>
              </div>
              <label>
                Paquete para compartir
                <textarea
                  readOnly
                  rows={4}
                  value={JSON.stringify(resolution.package)}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <CopyButton
                value={JSON.stringify(resolution.package)}
                label="Copiar paquete de resolución"
              />
            </>
          )}
        </section>
      )}
    </>
  );
}
