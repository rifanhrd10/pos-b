import type { NextRequest } from "next/server";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { resolveMediaUrl } from "@/lib/expenses";
import { handleReceiptFileUpload } from "@/lib/mobile-expenses";

export async function POST(request: NextRequest) {
  try {
    await authenticateMobile(request);

    const formData = await request.formData();
    const file = (formData.get("file") ?? formData.get("receipt")) as File | null;
    if (!file || typeof file === "string") {
      throw new MobileApiError(400, "NO_FILE", "File gambar wajib dikirim pada field 'file'");
    }

    const saved = await handleReceiptFileUpload(file);

    return noStoreJson(
      {
        success: true,
        url: saved.url,
        fullUrl: resolveMediaUrl(saved.url),
        filename: saved.filename,
        size: saved.size,
      },
      201,
    );
  } catch (error) {
    return apiError(error);
  }
}
