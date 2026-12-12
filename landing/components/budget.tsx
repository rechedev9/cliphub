"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { monthlyBudget } from "@/lib/playground";
import { type Locale } from "@/lib/site";

export function Budget({ en }: Locale) {
  const [values, setValues] = useState([12, 45, 15, 20]);
  const fields = en
    ? ["Videos per month", "Editing minutes per video now", "Minutes per video with Studio, estimated by you", "Value of your time (€/hour)"]
    : ["Vídeos al mes", "Minutos de edición por vídeo ahora", "Minutos por vídeo con Studio según tu estimación", "Valor de tu hora (€)"];
  const [count, before, after, rate] = values;
  const { hours, value } = monthlyBudget({ count, before, after, rate });
  const fmt = new Intl.NumberFormat(en ? "en-GB" : "es-ES", { maximumFractionDigits: 2 });
  const units = ["", " min", " min", " €"];
  const extra = hours < 0;
  const less = en ? "saved per month" : "menos al mes";
  const more = en ? "more per month" : "más al mes";
  return (
    <section id="calculadora" className="block budget">
      <div className="shell split">
        <div>
          <div className="eyebrow"><span className="dash" />{en ? "Editing calculator" : "Calculadora de edición"}</div>
          <h2>{en ? "How much is " : "¿Cuánto vale "}<em>{en ? "your time?" : "tu tiempo?"}</em></h2>
          <p>{en ? "Compare the time you spend editing with your own estimate for Studio. Include setup, capture and review." :
            "Compara tu tiempo de edición con el que crees que dedicarías en Studio. Incluye la preparación, la captura y la revisión."}</p>
          <div className="estimate" aria-live="polite">
            <strong>{fmt.format(Math.abs(hours))} h</strong> {extra ? more : less}
            <small>{en ? "Equivalent time value" : "Valor equivalente del tiempo"} · {fmt.format(Math.abs(value))} €</small>
          </div>
          <a className="textlink" href="#descargar">{en ? "Try with my own demo" : "Probar con mi demo"}<ArrowRight /></a>
        </div>
        <div className="workbench">
          {fields.map((label, index) => (
            <label key={label}>
              <span className="row">{label}<b>{values[index]}{units[index]}</b></span>
              <input type="range" min={0} max={[100, 240, 240, 200][index]} step={1} value={values[index]}
                aria-label={label} aria-valuetext={values[index] + units[index]}
                onChange={(e) => setValues(values.map((old, i) => index === i ? e.target.valueAsNumber : old))} />
            </label>
          ))}
          <small>{en ? "Example inputs. Actual editing time depends on your workflow and PC." :
            "Valores de ejemplo. El tiempo real depende de tu forma de trabajar y de tu PC."}</small>
        </div>
      </div>
    </section>
  );
}
