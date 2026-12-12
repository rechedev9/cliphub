import { meta } from "@/components/site";
import Home from "@/components/home";
export const metadata = meta(true);
export default function Page() {
  return <Home en={true} />;
}
