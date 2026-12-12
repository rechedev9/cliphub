import type { MetadataRoute } from "next";
import { SITE, home, route } from "@/lib/site";
import { guides } from "@/lib/guides";
export const dynamic = "force-static";
export default function sitemap(): MetadataRoute.Sitemap {
  return [false, true].flatMap((en) =>
    [home(en), ...guides.map((g) => route(en, g.slug))].map((path) => ({ url: SITE + path })),
  );
}
