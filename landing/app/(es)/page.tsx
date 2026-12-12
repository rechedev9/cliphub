import { meta } from "@/components/site";
import Home from "@/components/home";
export const metadata = meta(false);
export default function Page() {
  return <Home en={false} />;
}
