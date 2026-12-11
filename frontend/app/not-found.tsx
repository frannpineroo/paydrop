import Link from "next/link";
export default function NotFound() {
  return (
    <div className="empty">
      <h1>Esta página no existe</h1>
      <p>Volvé a tus contratos para continuar.</p>
      <Link className="button button-primary" href="/">
        Mis contratos
      </Link>
    </div>
  );
}
