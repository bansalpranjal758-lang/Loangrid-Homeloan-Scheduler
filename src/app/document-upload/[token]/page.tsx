import { CustomerDocumentUploadPortal } from "@/components/CustomerDocumentUploadPortal";

export default async function DocumentUploadPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <CustomerDocumentUploadPortal token={token} />;
}
