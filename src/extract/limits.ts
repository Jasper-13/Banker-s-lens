/** Netlify allows 6 MB per request and a PDF sent as base64 grows by a third, so the PDF itself must stay under this. */
export const MAX_PDF_BYTES = 4_400_000;
