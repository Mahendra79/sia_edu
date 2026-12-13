import { API_BASE_URL } from "../services/api";
import { courseService } from "../services/courseService";

// Lesson media lives on Cloudflare. The browser loads https links from there
// directly so the files never pass through the Render backend (which is billed for
// bandwidth). The backend /pdf/ proxy is only a fallback, e.g. while the Cloudflare
// bucket has no CORS rule for this site yet, or for a link that is not https.

export const isDirectMediaUrl = (value) => /^https:\/\//i.test(String(value || "").trim());

export const isBackendUrl = (value) => String(value || "").startsWith(API_BASE_URL);

export const lessonPdfProxyUrl = (lessonId) => `${API_BASE_URL}/courses/lms/lessons/${lessonId}/pdf/`;

export function warnPdfFallback(pdfUrl) {
  console.warn(
    `Lesson PDF was loaded through the backend because ${pdfUrl} could not be fetched directly. ` +
      "Check the CORS policy on the Cloudflare bucket.",
  );
}

// The LMS outline only says whether a lesson has a PDF; the link itself comes from the
// lesson detail endpoint, which applies the same enrollment check as the PDF proxy.
export async function resolveLessonPdfUrl(lessonId) {
  try {
    const response = await courseService.getLessonDetail(lessonId);
    return String(response.data?.pdf_url || "").trim();
  } catch {
    return "";
  }
}

export async function fetchLessonPdfBlob(lessonId, pdfUrl) {
  if (isDirectMediaUrl(pdfUrl)) {
    try {
      const response = await fetch(String(pdfUrl).trim(), { credentials: "omit" });
      if (response.ok) {
        return await response.blob();
      }
    } catch {
      // Missing CORS rule or a network error: use the backend below.
    }
    warnPdfFallback(pdfUrl);
  }

  const response = await courseService.downloadLessonPdf(lessonId);
  return new Blob([response.data], { type: response.headers?.["content-type"] || "application/pdf" });
}
