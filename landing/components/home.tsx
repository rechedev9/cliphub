import { ArrowRight, Check, ChevronDown, Code2, ShieldCheck } from "lucide-react";
import {
  APP_NAME,
  CHECKSUM,
  DOWNLOAD_URL,
  INSTALLER,
  INSTALLER_SIZE,
  RELEASE_URL,
  RELEASE_VERSION,
  REPO_URL,
  SERVICE_CONTACT_URL,
  route,
  type Locale,
} from "@/lib/site";
import { DownloadActions, Header, Wordmark } from "@/components/navigation";
import { Broadcast, Shorts, Streams } from "@/components/previews";
import Story from "@/components/story";
import { Playground } from "./playground";
import { Gallery, Inside } from "./showcase";
import { Budget } from "./budget";
import { guides } from "@/lib/guides";

export function Download({ en }: Locale) {
  return (
    <section id="descargar" className="block download">
      <div className="shell split">
        <div>
          <div className="eyebrow">
            <span className="dash" /> {APP_NAME} / {RELEASE_VERSION} / {INSTALLER_SIZE}
          </div>
          <h2>
            {en ? "Your next" : "Tu próxima"}
            <br />
            <em>{en ? "video." : "jugada."}</em>
          </h2>
          <DownloadActions en={en} />
        </div>
        <div className="requirements">
          <h3>
            <ShieldCheck />
            {en ? "Before you install" : "Antes de instalar"}
          </h3>
          <p>
            {en
              ? "64-bit Windows 10 or 11. For demos, install CS2 and sign into Steam. Studio sets up HLAE. A dedicated GPU is recommended."
              : "Windows 10 u 11 de 64 bits. Para las demos, instala CS2 e inicia sesión en Steam. Studio instala HLAE. Recomendamos una gráfica dedicada."}
          </p>
          <p>
            {en
              ? "Allow about 1 GB for installation and extra space for video. Each minute captured and rendered can take roughly 450 MB."
              : "Reserva alrededor de 1 GB para la instalación y espacio adicional para los vídeos. Cada minuto de captura y montaje puede ocupar unos 450 MB."}
          </p>
          <p>
            {en
              ? "The unsigned installer keeps its original filename for updates. Verify its checksum before running it."
              : "El instalador aún no está firmado y conserva su nombre original para las actualizaciones. Comprueba su suma de verificación antes de ejecutarlo."}
          </p>
          <code>{INSTALLER}</code>
          <div className="links">
            <a href={CHECKSUM}>SHA256SUMS.txt</a>
            <a href={RELEASE_URL}>{en ? "Release notes" : "Notas de versión"}</a>
            <a href={SERVICE_CONTACT_URL}>{en ? "Support" : "Soporte"}</a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Footer({ en }: Locale) {
  return (
    <footer>
      <div className="shell">
        <div className="row">
          <Wordmark en={en} />
          <a href={REPO_URL}>
            <Code2 /> GitHub
          </a>
        </div>
        <div className="links">
          {guides.map((g) => (
            <a key={g.slug} href={route(en, g.slug)}>
              {en ? g.en[0] : g.es[0]}
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}

function Proof({ en }: Locale) {
  const stats = [
    ["100+", en ? "Studio users" : "Usuarios de Studio"],
    ["130+", en ? "Releases" : "Versiones publicadas"],
    ["10", en ? "Shorts per batch, max." : "Shorts por lote como máximo"],
    ["9:16 · 16:9", en ? "Video formats" : "Formatos de vídeo"],
  ];
  return (
    <aside className="proof" aria-label={en ? "Studio in numbers" : "Studio en cifras"}>
      <div className="shell">
        <dl>{stats.map(([value, name]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <a href={REPO_URL + "#readme"}>{en ? "Users and releases according to the project" : "Usuarios y versiones según el proyecto"} <ArrowRight /></a>
      </div>
    </aside>
  );
}

function Resources({ en }: Locale) {
  return (
    <section className="block resources" id="guias">
      <div className="shell">
        <div className="eyebrow"><span className="dash" />{en ? "Free resources" : "Recursos gratuitos"}</div>
        <h2>{en ? "Guides and " : "Guías y "}<em>{en ? "tools." : "herramientas."}</em></h2>
        <div>
          {guides.filter((g) => !["privacy", "edit", "download"].includes(g.preview)).map((guide) => (
            <a key={guide.slug} href={route(en, guide.slug)}>
              {en ? guide.en[0] : guide.es[0]} <ArrowRight />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Home({ en }: Locale) {
  const faq = en
    ? [
        [
          "Is Studio free?",
          "You can start for free with no account or credit card. The optional editing service is quoted separately.",
        ],
        [
          "What files can I open?",
          "Open .dem, .dem.zst and .dem.gz files, use a matchmaking share code or choose a pro match. For streams, use a VOD link or a local MP4.",
        ],
        [
          "Do I have to record while playing?",
          "No. Once the match ends, Studio opens CS2 to record the plays from the demo. Capture takes time and uses your PC.",
        ],
        [
          "Does Studio post to my accounts?",
          "You control the upload. Studio prepares an MP4 and can suggest a title, description and tags for YouTube.",
        ],
        [
          "What stays on my PC?",
          "Local editing keeps your demos and videos on your computer. Technical diagnostics and usage reporting are optional. Linking a workspace enables sync. For managed editing you send us the material you choose.",
        ],
      ]
    : [
        [
          "¿Es gratis?",
          "Puedes empezar gratis, sin cuenta ni tarjeta. El servicio opcional de edición se presupuesta aparte.",
        ],
        [
          "¿Qué archivos puedo abrir?",
          "Abre archivos .dem, .dem.zst o .dem.gz, pega un código de Matchmaking o elige un partido pro. Para streams puedes usar un enlace al VOD o un MP4 local.",
        ],
        [
          "¿Tengo que grabar mientras juego?",
          "No. Al terminar la partida, Studio abre CS2 y graba las jugadas desde la demo. La captura lleva tiempo y utiliza tu PC.",
        ],
        [
          "¿Studio publica en mis cuentas?",
          "Tú controlas la subida. Studio prepara el MP4 y puede sugerirte título, descripción y etiquetas para YouTube.",
        ],
        [
          "¿Qué se queda en mi PC?",
          "La edición local mantiene tus demos y vídeos en el ordenador. Los diagnósticos y datos de uso son opcionales. Si vinculas un espacio de trabajo, se activa la sincronización. En el servicio de edición nos envías el material que elijas.",
        ],
      ];
  const data = [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: APP_NAME,
      operatingSystem: "Windows",
      applicationCategory: "MultimediaApplication",
      softwareVersion: RELEASE_VERSION,
      downloadUrl: DOWNLOAD_URL,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faq.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
    },
  ];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
      <Header en={en} />
      <main id="contenido">
        <Story en={en} />
        <Proof en={en} />
        <Playground en={en} />
        <Gallery en={en} />
        <Shorts en={en} />
        <Broadcast en={en} />
        <Streams en={en} />
        <Inside en={en} />
        <Budget en={en} />
        <section id="planes" className="block plans">
          <div className="shell">
            <div className="eyebrow">
              <span className="dash" />
              {en ? "Plans" : "Planes"}
            </div>
            <h2>
              {en ? "Choose how you " : "Elige cómo "}
              <em>{en ? "create." : "crear."}</em>
            </h2>
            <div className="split">
              <article>
                <span className="micro">{APP_NAME}</span>
                <h3>{en ? "Free to start" : "Gratis para empezar"}</h3>
                <ul>
                  {(en
                    ? ["Shorts, full matches and stream clips", "Local Windows editing", "No card or account needed"]
                    : ["Shorts, demo completa y clips de stream", "Edición local en Windows", "Sin tarjeta ni cuenta"]
                  ).map((l) => (
                    <li key={l}>
                      <Check />
                      {l}
                    </li>
                  ))}
                </ul>
                <a className="btn primary" href="#descargar">
                  {en ? "Get Studio" : "Descargar gratis"}
                  <ArrowRight />
                </a>
              </article>
              <section id="servicio">
                <span className="micro">{en ? "Editing service" : "Servicio de edición"}</span>
                <h3>{en ? "Custom quote" : "A tu medida"}</h3>
                <p>
                  {en
                    ? "Send us your demos or VODs. Agree on a format, volume and delivery schedule, then receive branded videos to publish."
                    : "Envíanos tus demos o VOD. Acordamos el formato, la cantidad y los plazos, y te entregamos los vídeos con tu marca."}
                </p>
                <a className="btn outline" href={route(en, "editing")}>
                  {en ? "Request a quote" : "Pedir presupuesto"}
                  <ArrowRight />
                </a>
              </section>
            </div>
          </div>
        </section>
        <section id="preguntas" className="block faq">
          <div className="shell split">
            <h2>{en ? "Common questions" : "Preguntas frecuentes"}</h2>
            <div>
              {faq.map(([q, a]) => (
                <details key={q}>
                  <summary>
                    {q}
                    <ChevronDown />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
        <Resources en={en} />
        <Download en={en} />
      </main>
      <Footer en={en} />
    </>
  );
}
