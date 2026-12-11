"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="empty">
      <h1>No pudimos cargar esta vista</h1>
      <p>Tu wallet no fue modificada. Intentá cargar la página otra vez.</p>
      <button className="button button-primary" onClick={reset}>
        Volver a intentar
      </button>
    </div>
  );
}
