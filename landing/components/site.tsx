import type { Metadata } from "next";
import { Barlow_Condensed, Inter } from "next/font/google";
import { notFound } from "next/navigation";
import { APP_NAME, SITE, home, route, SERVICE_CONTACT_URL, type Locale } from "@/lib/site";
import { guides } from "@/lib/guides";
import { Header, RequestEdit } from "./navigation";
import { Footer, Download } from "./home";
import { Broadcast, Shorts, Streams } from "./previews";
import Story from "./story";
import { Playground } from "./playground";
import { Budget } from "./budget";

const display = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["800", "900"],
  style: "italic",
  display: "swap",
  variable: "--display",
});
const sans = Inter({ subsets: ["latin"], display: "swap", variable: "--sans" });

export function Shell({ children, en }: Locale & { children: React.ReactNode }) {
  return (
    <html lang={en ? "en" : "es"} className={display.variable + " " + sans.variable}>
      <body>
        <a className="skip" href="#contenido">
          {en ? "Skip to content" : "Saltar al contenido"}
        </a>
        {children}
      </body>
    </html>
  );
}

export function meta(en: boolean, slug?: string): Metadata {
  const path = (english: boolean) => (slug ? route(english, slug) : home(english));
  const guide = guides.find((g) => g.slug === slug);
  const copy = en ? guide?.en : guide?.es;
  const images = [en ? "/en/opengraph-image.png" : "/opengraph-image"];
  const title =
    (copy?.[0] ?? (en ? "CS2 clips and Shorts from your demos" : "Clips y Shorts de CS2 desde tus demos")) +
    " | " +
    APP_NAME;
  const description =
    copy?.[1] ??
    (en
      ? "Turn CS2 demos into Shorts, full matches and clips on your PC. Explore an interactive example and download Studio for Windows."
      : "Convierte tus demos de CS2 en Shorts y partidos completos en tu PC. Prueba un ejemplo interactivo y descarga Studio gratis para Windows.");
  return {
    metadataBase: new URL(SITE),
    title,
    description,
    applicationName: APP_NAME,
    alternates: { canonical: path(en), languages: { es: path(false), en: path(true), "x-default": path(false) } },
    openGraph: {
      title,
      description,
      siteName: APP_NAME,
      type: "website",
      locale: en ? "en_US" : "es_ES",
      url: path(en),
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export type PageProps = { params: Promise<{ slug: string }> };
export function Guide({ en, slug }: Locale & { slug: string }) {
  const g = guides.find((item) => item.slug === slug);
  if (!g) notFound();
  const [title, lead, detail] = en ? g.en : g.es;
  const tool = ["lab", "budget"].includes(g.preview);
  return (
    <>
      <Header en={en} slug={slug} />
      <main id="contenido">
        <article className={tool ? "block shell guide tool-guide" : "block shell guide"}>
          <div className="eyebrow">
            <span className="dash" />
            {APP_NAME}
          </div>
          {g.preview === "story" ? <h2>{title}</h2> : <h1>{title}</h1>}
          <p>{lead}</p>
          {tool ? (
            <details>
              <summary>{en ? "How it works" : "Cómo funciona"}</summary>
              <p>{detail}</p>
            </details>
          ) : <p>{detail}</p>}
          {g.preview === "edit" && <RequestEdit en={en} />}
          {["privacy", "edit"].includes(g.preview) && (
            <a className="textlink" href={SERVICE_CONTACT_URL}>
              {en ? "Contact us" : "Habla con nosotros"}
            </a>
          )}
        </article>
        {g.preview === "story" && <Story en={en} />}
        {["story", "lab"].includes(g.preview) && <Playground en={en} />}
        {g.preview === "budget" && <Budget en={en} />}
        {g.preview === "shorts" && <Shorts en={en} />}
        {g.preview === "match" && <Broadcast en={en} />}
        {g.preview === "stream" && <Streams en={en} />}
        {!["privacy", "edit"].includes(g.preview) && <Download en={en} />}
      </main>
      <Footer en={en} />
    </>
  );
}
