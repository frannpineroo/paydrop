"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { WalletButton } from "@/components/wallet-button";
import { CopyButton, Notice } from "@/components/ui";
import {
  DAY,
  errorMessage,
  money,
  parseAmount,
  total,
  type Currency,
  type Proposal,
} from "@/lib/model";
import { encodeProposal } from "@/lib/proposal";
import { DEMO_CLIENT, DEMO_FREELANCER } from "@/lib/demo";

const futureDate = (days: number) =>
  new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
export default function NewProposal() {
  const { demo, identity, config, live } = useApp();
  const [title, setTitle] = useState(""),
    [client, setClient] = useState(""),
    [freelancer, setFreelancer] = useState("");
  const [currency, setCurrency] = useState<Currency>("ADA"),
    [policy, setPolicy] = useState(""),
    [assetName, setAssetName] = useState("74555344"),
    [decimals, setDecimals] = useState(6);
  const [review, setReview] = useState(3),
    [milestones, setMilestones] = useState([
      { title: "", description: "", amount: "", deadline: futureDate(7) },
    ]);
  const [error, setError] = useState(""),
    [link, setLink] = useState("");
  const effectiveFreelancer = freelancer || (demo ? DEMO_FREELANCER : identity);
  const effectiveClient = client || (demo ? DEMO_CLIENT : "");
  const asset =
    currency === "ADA"
      ? { policy: "", name: "", decimals: 6 }
      : {
          policy: demo
            ? policy || "d".repeat(56)
            : (config?.deployment?.tUSDPolicy ?? ""),
          name: demo ? assetName : "74555344",
          decimals: demo ? decimals : 0,
        };
  function update(index: number, field: string, value: string) {
    setLink("");
    setMilestones((ms) =>
      ms.map((m, i) => (i === index ? { ...m, [field]: value } : m)),
    );
  }
  const amounts = milestones.map((m) => {
    try {
      return parseAmount(m.amount, asset.decimals);
    } catch {
      return "0";
    }
  });
  const sum = total({
    milestones: milestones.map((m, i) => ({
      ...m,
      amount: amounts[i],
      deadline: 0,
    })),
  });
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLink("");
    try {
      const addressPattern = /^addr_test1[0-9a-z]{30,150}$/;
      if (
        !demo &&
        (!addressPattern.test(effectiveClient) ||
          !addressPattern.test(effectiveFreelancer))
      )
        throw new Error(
          "Ingresá direcciones de wallet de testnet válidas para ambas partes.",
        );
      if (effectiveClient === effectiveFreelancer)
        throw new Error(
          "El cliente y el freelancer deben tener wallets distintas.",
        );
      if (!demo) {
        const { deserializeAddress } = await import("@meshsdk/core");
        try {
          if (
            !deserializeAddress(effectiveClient).pubKeyHash ||
            !deserializeAddress(effectiveFreelancer).pubKeyHash
          )
            throw new Error("key");
        } catch {
          throw new Error(
            "Verificá las dos direcciones: deben ser wallets de testnet con una credencial de pago por clave.",
          );
        }
      }
      const proposal: Proposal = {
        version: 1,
        title: title.trim(),
        client: effectiveClient,
        freelancer: effectiveFreelancer,
        currency,
        asset,
        reviewPeriod: review * DAY,
        milestones: milestones.map((m) => ({
          title: m.title.trim(),
          description: m.description.trim(),
          amount: parseAmount(m.amount, asset.decimals),
          deadline: new Date(`${m.deadline}T23:59:00`).getTime(),
        })),
      };
      if (proposal.milestones.some((m) => m.deadline <= Date.now()))
        throw new Error(
          "Todas las fechas de entrega deben estar en el futuro.",
        );
      setLink(`${window.location.origin}/p#${encodeProposal(proposal)}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <>
      <Link className="back-link" href="/">
        Mis contratos / Nueva propuesta
      </Link>
      <div className="page-heading">
        <div>
          <h1>Creá tu propuesta.</h1>
          <p>
            Definí las entregas. Compartí el link. Empezá con el pago protegido.
          </p>
        </div>
      </div>
      <form
        onSubmit={submit}
        className="form-layout"
        onChange={() => setLink("")}
      >
        <div className="form-sections">
          {!demo && !identity && (
            <div className="connect-inline panel">
              <div>
                <strong>Usá tu dirección de wallet</strong>
                <p>
                  Conectala para completar tus datos, o pegá la dirección donde
                  vas a recibir los pagos.
                </p>
              </div>
              <WalletButton />
            </div>
          )}
          <section className="panel form-panel">
            <div className="form-section-title">
              <span className="step-number">1</span>
              <div>
                <h2>El proyecto y las partes</h2>
                <p>Estos datos viajan en el link de la propuesta.</p>
              </div>
            </div>
            <label>
              Nombre del proyecto
              <input
                required
                maxLength={120}
                placeholder="Ej. Identidad de marca · Estudio Norte"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              Wallet del freelancer
              <input
                required
                maxLength={170}
                value={effectiveFreelancer}
                placeholder="addr_test1…"
                onChange={(e) => setFreelancer(e.target.value)}
              />
              <small>La dirección que recibirá los pagos.</small>
            </label>
            <label>
              Wallet del cliente
              <input
                required
                maxLength={170}
                value={effectiveClient}
                placeholder="addr_test1…"
                onChange={(e) => setClient(e.target.value)}
              />
              <small>
                La dirección que depositará y revisará las entregas.
              </small>
            </label>
            <div className="field-row">
              <label>
                Moneda
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                >
                  <option value="ADA">ADA</option>
                  <option value="tUSD">tUSD · token de prueba</option>
                </select>
              </label>
              <label>
                Período de revisión
                <select
                  value={review}
                  onChange={(e) => setReview(Number(e.target.value))}
                >
                  <option value={1}>1 día</option>
                  <option value={3}>3 días</option>
                  <option value={7}>7 días</option>
                  <option value={14}>14 días</option>
                </select>
              </label>
            </div>
            {currency === "tUSD" && (
              <details className="asset-fields">
                <summary>tUSD · Token de prueba verificado</summary>
                <label>
                  Policy ID del token
                  <input
                    readOnly={!demo}
                    required={!demo}
                    pattern="[a-f0-9]{56}"
                    maxLength={56}
                    placeholder={
                      demo
                        ? "Token de ejemplo de la demo"
                        : "56 caracteres hexadecimales"
                    }
                    value={demo ? policy : asset.policy}
                    onChange={(e) => setPolicy(e.target.value)}
                  />
                </label>
                <div className="field-row">
                  <label>
                    Nombre del activo (hex)
                    <input
                      required
                      maxLength={64}
                      pattern="([a-f0-9]{2})*"
                      readOnly={!demo}
                      value={asset.name}
                      onChange={(e) => setAssetName(e.target.value)}
                    />
                  </label>
                  <label>
                    Decimales
                    <input
                      required
                      type="number"
                      min={0}
                      max={12}
                      readOnly={!demo}
                      value={asset.decimals}
                      onChange={(e) => setDecimals(Number(e.target.value))}
                    />
                  </label>
                </div>
                <small>
                  tUSD es un token de prueba sin valor real. En la red se usan
                  unidades enteras del token desplegado.
                </small>
              </details>
            )}
          </section>
          <section className="panel form-panel">
            <div className="form-section-title">
              <span className="step-number">2</span>
              <div>
                <h2>Dividí el trabajo en hitos</h2>
                <p>Una entrega concreta y un pago para cada paso.</p>
              </div>
            </div>
            {milestones.map((m, i) => (
              <fieldset className="milestone-form" key={i}>
                <legend>Hito {i + 1}</legend>
                {milestones.length > 1 && (
                  <button
                    type="button"
                    className="remove-milestone icon-button"
                    aria-label={`Eliminar hito ${i + 1}`}
                    onClick={() =>
                      setMilestones((ms) => ms.filter((_, n) => n !== i))
                    }
                  >
                    <Icon name="close" size={17} />
                  </button>
                )}
                <label>
                  Qué vas a entregar
                  <input
                    required
                    maxLength={120}
                    placeholder="Ej. Sistema de identidad"
                    value={m.title}
                    onChange={(e) => update(i, "title", e.target.value)}
                  />
                </label>
                <label>
                  Alcance de la entrega
                  <textarea
                    maxLength={2000}
                    rows={2}
                    placeholder="Detallá qué incluye este hito y cómo se considera terminado."
                    value={m.description}
                    onChange={(e) => update(i, "description", e.target.value)}
                  />
                </label>
                <div className="field-row">
                  <label>
                    Monto en {currency}
                    <input
                      required
                      inputMode="decimal"
                      placeholder="0.00"
                      value={m.amount}
                      onChange={(e) => update(i, "amount", e.target.value)}
                    />
                  </label>
                  <label>
                    Fecha límite de entrega
                    <input
                      required
                      type="date"
                      min={futureDate(0)}
                      value={m.deadline}
                      onChange={(e) => update(i, "deadline", e.target.value)}
                    />
                    <small>A las 23:59 de tu zona horaria.</small>
                  </label>
                </div>
              </fieldset>
            ))}
            <button
              className="button button-secondary full dashed"
              type="button"
              disabled={milestones.length >= 20}
              onClick={() =>
                setMilestones((ms) => [
                  ...ms,
                  {
                    title: "",
                    description: "",
                    amount: "",
                    deadline: futureDate(14),
                  },
                ])
              }
            >
              <Icon name="plus" size={17} />
              Agregar hito
            </button>
          </section>
        </div>
        <aside className="proposal-summary panel">
          <span className="summary-icon">
            <Icon name="file" size={24} />
          </span>
          <h2>Tu propuesta</h2>
          <p className="muted">{title || "Tu próximo gran proyecto"}</p>
          <div className="summary-amount">
            {money(sum, asset.decimals)}
            <span>{currency}</span>
          </div>
          <dl className="detail-list">
            <div>
              <dt>Entregas</dt>
              <dd>
                {milestones.length} {milestones.length === 1 ? "hito" : "hitos"}
              </dd>
            </div>
            <div>
              <dt>Revisión por hito</dt>
              <dd>
                {review} {review === 1 ? "día" : "días"}
              </dd>
            </div>
            <div>
              <dt>{demo ? "Comisión de referencia" : "Comisión actual"}</dt>
              <dd>
                {demo
                  ? "1,5%"
                  : live.settings
                    ? `${Number(live.settings.feeBps) / 100}%`
                    : "Se lee al conectar"}
              </dd>
            </div>
          </dl>
          <p className="small-note">
            La comisión definitiva se fija al depositar. El cliente podrá
            revisar los términos antes de firmar.
          </p>
          {error && <Notice kind="warning">{error}</Notice>}
          <button className="button button-primary full" type="submit">
            <Icon name="link" size={18} />
            Generar link de propuesta
          </button>
          <p className="summary-footnote">
            <Icon name="shield" size={14} />
            Crear el link no mueve fondos.
          </p>
          {link && (
            <div className="generated-link">
              <Notice kind="success">
                Tu propuesta está lista para compartir.
              </Notice>
              <label>
                Link para el cliente
                <textarea
                  readOnly
                  value={link}
                  rows={3}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <CopyButton value={link} />
              <a href={link} className="text-link">
                Revisar propuesta <Icon name="external" size={14} />
              </a>
            </div>
          )}
        </aside>
      </form>
    </>
  );
}
