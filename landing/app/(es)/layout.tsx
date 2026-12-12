import { Shell } from "@/components/site";
import "../globals.css";
import { SITE } from "@/lib/site";
export const metadata = { metadataBase: new URL(SITE) };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Shell en={false}>{children}</Shell>;
}
