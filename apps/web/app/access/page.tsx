import { AccessPinClient } from "@/components/access-pin-client";

type PageProps = {
  searchParams: Promise<{ next?: string }>;
};

export default async function AccessPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const next = params.next && params.next.startsWith("/") ? params.next : "/";
  return <AccessPinClient nextPath={next} />;
}
