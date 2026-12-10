import { connection } from "@/lib/server-config";

export const dynamic = "force-dynamic";
const readable =
  /^(genesis|epochs\/latest(?:\/parameters)?|blocks\/latest|addresses\/addr[\w]+(?:\/(?:utxos|transactions|extended)(?:\/[a-f0-9]+)?)?|txs\/[a-f0-9]{64}(?:\/(?:utxos|metadata))?|assets\/[a-f0-9]+(?:\/(?:addresses|transactions))?|scripts\/[a-f0-9]{56}(?:\/(?:cbor|json))?)$/;
export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const route = path.join("/");
  if (!readable.test(route))
    return Response.json({ error: "Consulta no admitida." }, { status: 400 });
  const params = new URL(request.url).searchParams;
  const query = new URLSearchParams();
  for (const key of ["page", "count", "order", "from", "to"]) {
    const value = params.get(key);
    if (value && /^(?:\d{1,10}(?::\d{1,6})?|asc|desc)$/.test(value))
      query.set(key, value);
  }
  try {
    const { upstream } = connection();
    if (!upstream)
      return Response.json(
        { error: "Proveedor sin configurar. Podés usar el modo demo." },
        { status: 503 },
      );
    const response = await fetch(
      `${upstream.replace(/\/$/, "")}/${route}?${query}`,
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
      },
    );
    // Never forward upstream errors/headers: Demeter URLs contain credentials.
    if (!response.ok)
      return Response.json(
        { error: "La consulta de red no se pudo completar." },
        { status: response.status === 404 ? 404 : 502 },
      );
    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "El proveedor de red no responde. Intentá nuevamente." },
      { status: 502 },
    );
  }
}
