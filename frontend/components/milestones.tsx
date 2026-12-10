"use client";
import { useState } from "react";
import { useApp } from "./providers";
import { Badge, Modal, Notice, SafeProof } from "./ui";
import { Icon } from "./icons";
import {
  actionText,
  allowedActions,
  date,
  errorMessage,
  fee,
  money,
  type Action,
  type Contract,
  type Role,
} from "@/lib/model";

export function ActionButtons({
  contract,
  index,
  role,
  now,
  onAction,
}: {
  contract: Contract;
  index?: number;
  role: Role;
  now: number;
  onAction: (action: Action) => void;
}) {
  const actions = allowedActions(
    contract,
    index === undefined ? undefined : contract.milestones[index],
    role,
    now,
  );
  return (
    <div className="action-buttons">
      {actions.map((action) => (
        <button
          key={action}
          className={`button ${action === "Dispute" || action === "Withdraw" ? "button-secondary" : "button-primary"}`}
          onClick={() => onAction(action)}
        >
          {actionText[action]}
        </button>
      ))}
    </div>
  );
}
export function MilestoneList({ contract: c }: { contract: Contract }) {
  const app = useApp();
  const [selected, setSelected] = useState<{
    action: Action;
    index?: number;
  }>();
  const [note, setNote] = useState(""),
    [error, setError] = useState("");
  const role = app.roleFor(c);
  const open = (action: Action, index?: number) => {
    setSelected({ action, index });
    setNote("");
    setError("");
  };
  return (
    <>
      {!c.accepted && !c.closed && (
        <Notice>
          El depósito está protegido. Falta que el freelancer revise y acepte el
          acuerdo antes de entregar. El cliente puede retirar los fondos hasta
          entonces.
        </Notice>
      )}
      <ActionButtons
        contract={c}
        role={role}
        now={app.now}
        onAction={(a) => open(a)}
      />
      <div className="milestone-list">
        {c.milestones.map((m, i) => {
          const isFinal = ["Paid", "Refunded", "Resolved"].includes(m.status);
          return (
            <article className={`milestone milestone-${m.status}`} key={i}>
              <div
                className={`milestone-node ${isFinal ? "finished" : m.status === "Delivered" || m.status === "Disputed" ? "current" : ""}`}
              >
                {isFinal ? (
                  <Icon name="check" size={17} />
                ) : (
                  <span>{i + 1}</span>
                )}
              </div>
              <div className="milestone-body">
                <div className="milestone-header">
                  <div>
                    <Badge status={m.status} />
                    <h3>{m.title}</h3>
                  </div>
                  <div className="milestone-price">
                    {money(m.amount, c.asset.decimals)}
                    <small>{c.currency}</small>
                  </div>
                </div>
                <p>{m.description}</p>
                <div className="milestone-meta">
                  <span>
                    <Icon name="clock" size={14} />
                    Entrega: {date(m.deadline)}
                  </span>
                  {m.status === "Delivered" && (
                    <span>
                      Revisión hasta {date((m.at ?? 0) + c.reviewPeriod)}
                    </span>
                  )}
                  {m.status === "Disputed" && (
                    <span>
                      Salida 50/50 desde{" "}
                      {date((m.at ?? 0) + c.disputeTimeout + 1)}
                    </span>
                  )}
                </div>
                {m.proof && <SafeProof proof={m.proof} />}
                {m.reason && (
                  <div className="dispute-reason">
                    <strong>Motivo de la disputa</strong>
                    <p>{m.reason}</p>
                  </div>
                )}
                {m.freelancerPayout && (
                  <p className="payout-line">
                    <Icon name="check" size={14} />
                    {money(m.freelancerPayout, c.asset.decimals)} {c.currency}{" "}
                    al freelancer después de comisiones
                  </p>
                )}
                {app.demo && (
                  <ActionButtons
                    contract={c}
                    index={i}
                    role={role}
                    now={app.now}
                    onAction={(a) => open(a, i)}
                  />
                )}
                {m.status === "Delivered" &&
                  role === "freelancer" &&
                  app.now <= (m.at ?? 0) + c.reviewPeriod && (
                    <p className="waiting-line">
                      <Icon name="clock" size={14} />
                      Tu cliente está en su período de revisión.
                    </p>
                  )}
              </div>
            </article>
          );
        })}
      </div>
      {selected && (
        <Modal
          title={actionText[selected.action]}
          onClose={() => setSelected(undefined)}
        >
          <p className="muted">
            {selected.index === undefined
              ? c.title
              : c.milestones[selected.index].title}
          </p>
          <Notice>
            Esta acción modifica sólo los datos locales de la demo. No se firma
            ni envía una transacción.
          </Notice>
          {["Approve", "ClaimTimeout"].includes(selected.action) &&
            selected.index !== undefined && (
              <div className="payout-preview">
                <span>El freelancer recibe</span>
                <strong>
                  {money(
                    BigInt(c.milestones[selected.index].amount) -
                      fee(
                        BigInt(c.milestones[selected.index].amount),
                        c.feeBps,
                      ),
                    c.asset.decimals,
                  )}{" "}
                  {c.currency}
                </strong>
                <small>Comisión: {c.feeBps / 100}%</small>
              </div>
            )}
          {selected.action === "Withdraw" && (
            <p>Se simulará el reembolso completo y se cerrará este contrato.</p>
          )}
          {selected.action === "DisputeTimeout" && (
            <p>
              La mitad del monto se asigna a cada parte. La mitad del freelancer
              paga la comisión normal; no se cobra arbitraje.
            </p>
          )}
          {selected.action === "Accept" && (
            <p>
              Confirmás que el depósito, los hitos y las fechas coinciden con lo
              acordado con tu cliente.
            </p>
          )}
          {selected.action === "Resolve" ? (
            <p>
              Usá la{" "}
              <a href="/arbiter" className="text-link">
                vista de arbitraje
              </a>{" "}
              para definir y revisar el reparto.
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  app.act(c.token, selected.action, selected.index, note);
                  setSelected(undefined);
                } catch (e) {
                  setError(errorMessage(e));
                }
              }}
            >
              {["Deliver", "Dispute"].includes(selected.action) && (
                <label>
                  {selected.action === "Deliver"
                    ? "Link o descripción de la prueba de entrega"
                    : "Motivo de la disputa"}
                  <textarea
                    autoFocus
                    required
                    maxLength={2000}
                    rows={4}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={
                      selected.action === "Deliver"
                        ? "Compartí dónde revisar tu trabajo y qué incluye."
                        : "Explicá qué parte del alcance acordado no se cumplió."
                    }
                  />
                </label>
              )}
              {error && <Notice kind="warning">{error}</Notice>}
              <div className="modal-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setSelected(undefined)}
                >
                  Volver
                </button>
                <button className="button button-primary" type="submit">
                  Simular: {actionText[selected.action].toLowerCase()}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
