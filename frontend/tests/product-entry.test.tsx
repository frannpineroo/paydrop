import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Providers, useApp } from "../components/providers";
import { demoContracts } from "../lib/demo";
import { Suspense } from "react";
import ContractPage from "../app/c/[token]/page";

vi.mock("@meshsdk/react", () => ({
  MeshProvider: ({ children }: { children: React.ReactNode }) => children,
  useWallet: () => ({
    connected: false,
    address: "",
    wallet: undefined,
    setPersist: () => {},
  }),
}));
vi.mock("../components/use-live", () => ({
  useLive: () => ({
    contracts: [],
    loading: false,
    ready: false,
    error: "",
    busy: false,
    pendingTokens: [],
    watch: vi.fn(),
    partyRole: () => "visitor",
  }),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});
function EntryProbe() {
  const app = useApp();
  return (
    <>
      <output>{app.demo ? "Modo demo" : "Modo real"}</output>
      <span>{app.contracts.length} contratos visibles</span>
      <button onClick={() => app.setDemo(true)}>Elegir demo</button>
      <button onClick={() => app.setDemo(false)}>Volver a real</button>
    </>
  );
}
describe("product entry", () => {
  it("does not reactivate demo after leaving a demo contract", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ network: "preprod", transactionsEnabled: false }),
      }),
    );
    const params = Promise.resolve({ token: "demo-orbita" });
    await act(async () => {
      render(
        <Providers>
          <EntryProbe />
          <Suspense fallback={<span>Cargando</span>}>
            <ContractPage params={params} />
          </Suspense>
        </Providers>,
      );
    });
    expect(await screen.findByText("Modo demo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Volver a real" }));
    expect(await screen.findByText("Modo real")).toBeTruthy();
  });
  it("starts in real mode even when the browser has saved demo data", async () => {
    localStorage.setItem(
      "paydrop.demo.v1",
      JSON.stringify({ version: 1, contracts: demoContracts() }),
    );
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({
          ok: true,
          json: async () => ({
            network: "preprod",
            transactionsEnabled: false,
          }),
        }),
    );
    render(
      <Providers>
        <EntryProbe />
      </Providers>,
    );
    expect(await screen.findByText("Modo real")).toBeTruthy();
    expect(screen.getByText("0 contratos visibles")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Elegir demo" }));
    expect(screen.getByText("Modo demo")).toBeTruthy();
    expect(screen.getByText("3 contratos visibles")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Volver a real" }));
    expect(screen.getByText("Modo real")).toBeTruthy();
  });
});
