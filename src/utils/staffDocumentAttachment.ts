export interface ProcessedStaffDocument {
  dataUrl: string;
  fileName: string;
  isPdf: boolean;
}

const MAX_DOC_DATA_URL_LEN = 218000;
const MAX_PDF_RAW_BYTES = 160 * 1024; // ~213KB base64

export function isSafeStaffDocumentDataUrl(value?: string): boolean {
  if (!value || typeof value !== 'string') return false;
  return /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(
    value.trim()
  );
}

export function isPdfDocumentDataUrl(value?: string): boolean {
  if (!value || typeof value !== 'string') return false;
  return /^data:application\/pdf;base64,/i.test(value.trim());
}

export function formatAadhaarDisplay(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  if (digits.length !== 12) return raw.trim();
  return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8, 12)}`;
}

export function sanitizeAttachmentFileName(name: string, fallback: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._\-\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 110);
  return cleaned || fallback;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

async function compressDocumentImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read the selected image file.'));
      image.src = objectUrl;
    });

    const dimensionSteps = [1200, 960, 760];
    const qualitySteps = [0.82, 0.7, 0.56];

    for (const maxDim of dimensionSteps) {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser canvas is unavailable for image processing.');
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const quality of qualitySteps) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= MAX_DOC_DATA_URL_LEN) {
          return dataUrl;
        }
      }
    }

    throw new Error(
      'Document image is too large even after compression. Please upload a clearer cropped photo.'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processStaffDocumentFile(
  file: File,
  fallbackBaseName: string
): Promise<ProcessedStaffDocument> {
  const isImage = /^image\/(jpeg|jpg|png|webp)$/i.test(file.type);
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (!isImage && !isPdf) {
    throw new Error('Only JPG, PNG, WebP images or PDF files are supported.');
  }

  if (isPdf) {
    if (file.size > MAX_PDF_RAW_BYTES) {
      throw new Error(
        'PDF file is too large (max 160 KB). Please compress the PDF or attach a JPG/PNG photo of the document.'
      );
    }
    const dataUrl = await readFileAsDataUrl(file);
    if (!isPdfDocumentDataUrl(dataUrl) || dataUrl.length > MAX_DOC_DATA_URL_LEN) {
      throw new Error(
        'PDF could not be attached (max 160 KB). Please attach a smaller PDF or a photo.'
      );
    }
    return {
      dataUrl,
      fileName: sanitizeAttachmentFileName(file.name, `${fallbackBaseName}.pdf`),
      isPdf: true,
    };
  }

  const compressed = await compressDocumentImage(file);
  const baseFileName = sanitizeAttachmentFileName(file.name, `${fallbackBaseName}.jpg`);
  const finalName = baseFileName.replace(/\.(png|webp)$/i, '.jpg');
  return {
    dataUrl: compressed,
    fileName: finalName,
    isPdf: false,
  };
}

export function triggerStaffDocumentDownload(dataUrl: string, fileName: string): void {
  if (!isSafeStaffDocumentDataUrl(dataUrl)) return;
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = sanitizeAttachmentFileName(
    fileName,
    isPdfDocumentDataUrl(dataUrl) ? 'document.pdf' : 'document.jpg'
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
