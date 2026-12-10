import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";

// components/milestones imports useApp from components/providers, which pulls in
// @meshsdk/react → @meshsdk/bitcoin → bip32. bip32 self-tests its secp256k1
// library on load, and under jsdom that check fails ("ecc library invalid").
// These tests render pure components that never touch the wallet, so stub it.
vi.mock("@meshsdk/react", () => ({
  MeshProvider: ({ children }: { children: ReactNode }) => children,
  useWallet: () => ({ connected: false, address: undefined }),
}));
import { ProposalMismatch } from "../components/proposal-review";
import { ActionButtons } from "../components/milestones";
import { allowedActions, DAY } from "../lib/model";
import { demoContracts } from "../lib/demo";

afterEach(cleanup);
const now = 1_800_000_000_000;
describe("proposal review", () => {
  it("warns when the deposited contract differs from the proposal", () => {
    const p = demoContracts(now)[0],
      deposited = structuredClone(p);
    deposited.reviewPeriod += DAY;
    render(<ProposalMismatch proposal={p} deposited={deposited} />);
    expect(screen.getByRole("alert").textContent).toContain("no coincide");
  });
  it("does not warn when the deposited terms match", () => {
    const p = demoContracts(now)[0];
    render(<ProposalMismatch proposal={p} deposited={p} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
describe("contract actions", () => {
  it("blocks acceptance while deposited terms cannot be verified", () => {
    const c = demoContracts(now)[1];
    render(
      <ActionButtons
        contract={c}
        role="freelancer"
        now={now}
        acceptanceBlocked
        onAction={() => {}}
      />,
    );
    expect(
      screen
        .getByRole("button", { name: "Aceptar contrato" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });
  it("only shows approval and dispute to the client during review", () => {
    const c = demoContracts(now)[0];
    const { rerender } = render(
      <ActionButtons
        contract={c}
        index={1}
        role="client"
        now={now}
        onAction={() => {}}
      />,
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Aprobar y liberar pago",
      "Abrir disputa",
    ]);
    rerender(
      <ActionButtons
        contract={c}
        index={1}
        role="freelancer"
        now={now}
        onAction={() => {}}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <ActionButtons
        contract={c}
        index={1}
        role="visitor"
        now={now + 5 * DAY}
        onAction={() => {}}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("enforces strict timeout boundaries and keeps client approval after the deadline", () => {
    const c = demoContracts(now)[0],
      m = c.milestones[1],
      end = m.at! + c.reviewPeriod;
    expect(allowedActions(c, m, "freelancer", end)).toEqual([]);
    expect(allowedActions(c, m, "freelancer", end + 1)).toEqual([
      "ClaimTimeout",
    ]);
    expect(allowedActions(c, m, "client", end)).toEqual(["Approve", "Dispute"]);
    expect(allowedActions(c, m, "client", end + 1)).toEqual(["Approve"]);
  });
  it("allows acceptance/withdrawal before acceptance and prevents deliveries", () => {
    const c = demoContracts(now)[1];
    expect(allowedActions(c, undefined, "freelancer", now)).toEqual(["Accept"]);
    expect(allowedActions(c, undefined, "client", now)).toEqual(["Withdraw"]);
    expect(allowedActions(c, c.milestones[0], "freelancer", now)).toEqual([]);
  });
  it("allows arbitration, emergency exits, refunds and closure only in their valid states", () => {
    const c = demoContracts(now)[2],
      m = c.milestones[0];
    expect(allowedActions(c, m, "arbiter", now)).toEqual(["Resolve"]);
    expect(allowedActions(c, m, "client", m.at! + c.disputeTimeout)).toEqual(
      [],
    );
    expect(
      allowedActions(c, m, "client", m.at! + c.disputeTimeout + 1),
    ).toEqual(["DisputeTimeout"]);
    m.status = "Pending";
    expect(allowedActions(c, m, "client", m.deadline + 1)).toEqual(["Refund"]);
    expect(allowedActions(c, undefined, "client", now)).toEqual([]);
    m.status = "Refunded";
    expect(allowedActions(c, undefined, "client", now)).toEqual(["Close"]);
    c.closed = true;
    expect(allowedActions(c, undefined, "client", now)).toEqual([]);
  });
});
