import "server-only";

// Files received from the public (quote requests, contact, job applications) are only accepted when they are
// ordinary documents or pictures. Anything that can run in a browser or on a computer (html, svg, js, exe, zip…)
// is refused: the administration opens these files.

const ALLOWED_EXTENSIONS = new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "jpg", "jpeg", "png", "webp"]);

/** Error message for the first file that is not allowed, or null when all are fine. */
export function refuseUpload(files: Array<File | null | undefined>): string | null {
  for (const file of files) {
    if (!file || file.size === 0) continue;
    const extension = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      return "Ce type de fichier n'est pas accepté. Envoyez un PDF, un document Word ou Excel, ou une image (JPG, PNG).";
    }
  }
  return null;
}
