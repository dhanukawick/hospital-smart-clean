import { ScannerClient } from "@/components/scanner/scanner-client";

type PageProps = {
  params: Promise<{ qrCode: string }>;
};

export default async function ScanPage({ params }: PageProps) {
  const { qrCode } = await params;
  return <ScannerClient qrCode={decodeURIComponent(qrCode)} />;
}
