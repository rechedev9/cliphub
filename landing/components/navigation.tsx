"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Copy, Download, Globe2, Mail, Menu, X } from "lucide-react";
import { APP_NAME, DOWNLOAD_URL, SERVICE_CONTACT_URL, SITE, home, route, type Locale } from "@/lib/site";
import { event } from "@/lib/events";

export function Wordmark({ en }: Locale) {
  return (
    <a className="brand" href={home(en)} aria-label={APP_NAME}>
      <img src="/brand/cliphub-mark.svg" width="38" height="38" alt="" />
      SocialPro <span>Studio</span>
    </a>
  );
}

export function Header({ en, slug = "" }: Locale & { slug?: string }) {
  const [open, setOpen] = useState(false);
  const links = [
    ["playground", en ? "Try for free" : "Probar gratis"],
    ["ejemplos", en ? "Examples" : "Ejemplos"],
    ["shorts", "Shorts"],
    ["demo-completa", en ? "Full match" : "Demo completa"],
    ["streams", "Streams"],
    ["planes", en ? "Pricing" : "Planes"],
    ["guias", en ? "Guides" : "Guías"],
  ];
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const start = slug ? home(en) : "";
  return (
    <header className="mast">
      <div className="shell">
        <Wordmark en={en} />
        <nav id="nav" className={open ? "open" : ""} aria-label={en ? "Main" : "Principal"}>
          {links.map(([id, label]) => (
            <a key={id} href={start + "#" + id} onClick={() => setOpen(false)}>
              {label}
            </a>
          ))}
          <a className="mobile-menu" href={start + "#servicio"} onClick={() => setOpen(false)}>
            {en ? "Editing service" : "Servicio de edición"}
          </a>
          <a className="mobile-menu" href={start + "#descargar"} onClick={() => setOpen(false)}>
            {en ? "Save for PC" : "Guardar para PC"}
          </a>
          <a className="mobile-menu" href={start + "#preguntas"} onClick={() => setOpen(false)}>
            FAQ
          </a>
        </nav>
        <div className="tools">
          <a className="language" aria-label={en ? "Español" : "English"} href={slug ? route(!en, slug) : home(!en)}>
            <Globe2 />
            {en ? "ES" : "EN"}
          </a>
          <a className="btn primary" onClick={() => setOpen(false)} href={start + "#descargar"}>
            <Download />
            {en ? "Download" : "Descargar"}
          </a>
          <button
            className="mobile-menu"
            aria-label={en ? "Menu" : "Menú"}
            aria-controls="nav"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}

export function DownloadActions({ en }: Locale) {
  const [status, setStatus] = useState("");
  const link = SITE + home(en) + "#descargar";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setStatus(en ? "Link copied" : "Enlace copiado");
      event("copy_link");
    } catch {
      setStatus(link);
    }
  };
  return (
    <>
      <div className="actions">
        <a className="btn primary" href={DOWNLOAD_URL} onClick={() => event("download_request")}>
          <Download />
          {en ? "Download for Windows" : "Descargar para Windows"}
        </a>
        <button className="btn outline" onClick={copy}>
          <Copy />
          {en ? "Copy link for PC" : "Copiar enlace para PC"}
        </button>
      </div>
      <span role="status">{status}</span>
    </>
  );
}

export function RequestEdit({ en }: Locale) {
  const [kind, setKind] = useState("Shorts");
  const [volume, setVolume] = useState("1-3");
  const request = en
    ? "My channel needs " + volume + " videos per week. Format: " + kind + ". Channel link: "
    : "Quiero " + volume + " vídeos a la semana en formato " + kind + ". Mi canal es ";
  return (
    <div className="workbench">
      <div className="inputs">
        <label>
          {en ? "Format" : "Formato"}
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option>Shorts</option>
            <option>Full Demo</option>
            <option>Shorts + Full Demo</option>
            <option>Streaming</option>
          </select>
        </label>
        <label>
          {en ? "Videos per week" : "Vídeos por semana"}
          <select value={volume} onChange={(e) => setVolume(e.target.value)}>
            <option>1-3</option>
            <option>4-7</option>
            <option>8+</option>
          </select>
        </label>
      </div>
      <a
        className="btn primary"
        href={
          SERVICE_CONTACT_URL +
          "?subject=" +
          encodeURIComponent("SocialPro Studio / " + kind) +
          "&body=" +
          encodeURIComponent(request)
        }
        onClick={() => event("service_draft")}
      >
        <Mail />
        {en ? "Prepare inquiry" : "Preparar consulta"}
        <ArrowUpRight />
      </a>
      <small>
        {en ? "Your email app opens with an editable draft." : "Se abrirá un borrador en tu aplicación de correo."}
      </small>
    </div>
  );
}
