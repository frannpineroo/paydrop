import { publicConfig } from "@/lib/server-config";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return Response.json(await publicConfig(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "No pudimos leer la configuración de red." },
      { status: 503 },
    );
  }
}
