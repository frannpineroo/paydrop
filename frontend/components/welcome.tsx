"use client";
import Link from "next/link";
import { useApp } from "./providers";
import { Icon } from "./icons";
import { WalletButton } from "./wallet-button";
import { OpenProposalButton } from "./open-proposal";

export function Welcome() {
  const { config, setDemo } = useApp();
  return (
    <section className="welcome">
      <div className="welcome-heading">
        <span className="welcome-context">
          <Icon name="shield" size={17} />
          Acuerdos claros, de principio a fin
        </span>
        <h1>
          Tu trabajo avanza.{" "}
          <br />
          Tu pago está protegido.
        </h1>
        <p>
          Dividí el proyecto en hitos. Acordá cada entrega y reservá el pago
          antes de empezar a trabajar.
        </p>
        <div className="welcome-actions">
          <WalletButton
            className="button button-primary"
            label="Conectar mi wallet"
          />
          <OpenProposalButton />
        </div>
        <p className="welcome-reassurance">
          Sin crear una cuenta. Vos confirmás cada firma en tu wallet.
        </p>
      </div>
      <div className="agreement-journey" aria-label="Cómo se protege el pago">
        <header>
          <span>
            <Icon name="file" size={19} />
            Un proyecto, un acuerdo
          </span>
          <Icon name="shield" size={21} />
        </header>
        <ol>
          <li>
            <span className="journey-node">
              <Icon name="file" size={22} />
            </span>
            <div>
              <strong>Primero, los términos.</strong>
              <p>
                Entregas, importes y fechas que ambas partes pueden revisar.
              </p>
            </div>
          </li>
          <li>
            <span className="journey-node">
              <Icon name="wallet" size={22} />
            </span>
            <div>
              <strong>Después, el pago protegido.</strong>
              <p>
                El cliente deposita y el freelancer acepta antes de empezar.
              </p>
            </div>
          </li>
          <li>
            <span className="journey-node">
              <Icon name="check" size={22} />
            </span>
            <div>
              <strong>Cada entrega libera un pago.</strong>
              <p>
                Con aprobación, un plazo de revisión y reglas para resolver
                desacuerdos.
              </p>
            </div>
          </li>
        </ol>
        <footer>
          <Icon name="link" size={16} />
          Todo empieza con un link de propuesta.
        </footer>
      </div>
      <div className="welcome-entry-points">
        <Link className="entry-point" href="/new">
          <span className="entry-icon">
            <Icon name="plus" size={23} />
          </span>
          <div>
            <h2>Tengo un proyecto para cobrar</h2>
            <p>Definí los hitos y compartí una propuesta con tu cliente.</p>
            <span className="text-link">
              Crear propuesta <Icon name="arrow" size={16} />
            </span>
          </div>
        </Link>
        <div className="entry-point entry-point-client">
          <span className="entry-icon">
            <Icon name="wallet" size={23} />
          </span>
          <div>
            <h2>Quiero contratar con confianza</h2>
            <p>
              Abrí la propuesta de tu freelancer y revisá el acuerdo completo.
            </p>
            <OpenProposalButton className="text-button entry-text-button" />
          </div>
        </div>
      </div>
      <div className="welcome-footnote">
        <p>
          {config?.network === "mainnet"
            ? "Paydrop usa Cardano para registrar los acuerdos y sus pagos."
            : `Esta versión usa ${config?.local ? "un devnet local" : (config?.network ?? "una red de pruebas de Cardano")}. Los activos de prueba no tienen valor real.`}
        </p>
        <button className="text-button" onClick={() => setDemo(true)}>
          Explorar con un ejemplo
        </button>
      </div>
    </section>
  );
}
