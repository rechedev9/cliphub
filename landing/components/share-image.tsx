import { ImageResponse } from "next/og";
import sharp from "sharp";
import path from "node:path";
import { APP_NAME } from "@/lib/site";

const [BRAND, PRODUCT] = APP_NAME.toUpperCase().split(" ");
const size = { width: 1200, height: 630 };

const FILL = { position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "flex" } as const;

export async function shareImage(en: boolean) {
  const frame = await sharp(path.join(process.cwd(), "public", "film", "desk.webp"))
    .resize(size.width, size.height)
    .jpeg()
    .toBuffer();
  const frameSource = `data:image/jpeg;base64,${frame.toString("base64")}`;

  return new ImageResponse(
    (
      <div style={{ position: "relative", width: "100%", height: "100%", display: "flex", backgroundColor: "#000" }}>
        <img alt="" src={frameSource} width={1200} height={630} style={{ ...FILL, objectFit: "cover" }} />
        <div
          style={{
            ...FILL,
            backgroundImage: "linear-gradient(90deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.6) 45%, rgba(0,0,0,0.05) 100%)",
          }}
        />
        <div style={{ position: "absolute", left: 64, top: 52, display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 800, letterSpacing: 6, color: "#fff" }}>{BRAND}</div>
          <div
            style={{
              display: "flex",
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: 4,
              color: "#000",
              backgroundColor: "#22e07c",
              padding: "4px 10px",
            }}
          >
            {PRODUCT}
          </div>
        </div>
        <div style={{ position: "absolute", left: 64, right: 64, bottom: 56, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 20, letterSpacing: 6, color: "#43f49b" }}>
            CS2 · SHORTS · FULL DEMO
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 14,
              flexDirection: "column",
              fontSize: 76,
              fontWeight: 800,
              lineHeight: 0.95,
              color: "#fff",
              fontStyle: "italic",
            }}
          >
            <div>{en ? "FROM MATCH" : "DE LA PARTIDA"}</div>
            <div style={{ color: "#43f49b" }}>{en ? "TO FEED." : "A TUS REDES."}</div>
          </div>
          <div style={{ display: "flex", marginTop: 22, width: 220, height: 10, backgroundColor: "#22e07c" }} />
        </div>
      </div>
    ),
    { ...size },
  );
}
