import { Guide, meta, type PageProps } from "@/components/site";
import { guides } from "@/lib/guides";
export const dynamicParams = false;
export function generateStaticParams() {
  return guides.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: PageProps) {
  return meta(false, (await params).slug);
}
export default async function Page({ params }: PageProps) {
  return <Guide en={false} slug={(await params).slug} />;
}
