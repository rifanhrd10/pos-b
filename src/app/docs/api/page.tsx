import type { Metadata } from "next";
import { ApiDocsClient } from "./api-docs-client";

export const metadata: Metadata = {
  title: "API Docs | Bayaro POS",
  description: "Dokumentasi lengkap dan API tester interaktif untuk Bayaro POS (Android & Web).",
};

export default function ApiDocsPage() {
  return <ApiDocsClient />;
}
