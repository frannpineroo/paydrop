"use client";
import { proposalMatches } from "@/lib/proposal";
import { type Proposal } from "@/lib/model";
import { Notice } from "./ui";

export function ProposalMismatch({
  proposal,
  deposited,
}: {
  proposal: Proposal;
  deposited?: Proposal;
}) {
  if (!deposited || proposalMatches(proposal, deposited)) return null;
  return (
    <Notice kind="warning">
      El contrato depositado no coincide con la propuesta del link. Revisá las
      partes, moneda, montos, fechas, términos y período de revisión antes de
      aceptar.
    </Notice>
  );
}
