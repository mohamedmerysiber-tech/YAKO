export interface CompressedImageResult {
  dataUrl: string;
  sizeBytes: number;
}

interface LoadedImageSource {
  width: number;
  height: number;
  drawTo: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}

async function loadImageSource(file: File): Promise<LoadedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        drawTo: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Format d\'image non pris en charge par le navigateur.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width || 800,
      height: img.naturalHeight || img.height || 600,
      drawTo: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function compressWithTarget(
  file: File,
  maxBytes: number,
  initialMaxDim: number,
  minDim = 420
): Promise<{ dataUrl: string; base64Part: string; sizeBytes: number }> {
  const source = await loadImageSource(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    source.cleanup();
    throw new Error('Impossible d\'initialiser la compression d\'image.');
  }

  let maxDim = initialMaxDim;
  let quality = 0.85;
  let dataUrl = '';
  let base64Part = '';
  let sizeBytes = Infinity;

  try {
    for (let attempt = 0; attempt < 9; attempt++) {
      const scale = Math.min(1, maxDim / Math.max(1, source.width, source.height));
      const width = Math.max(1, Math.round(source.width * scale));
      const height = Math.max(1, Math.round(source.height * scale));
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      source.drawTo(ctx, width, height);

      dataUrl = canvas.toDataURL('image/jpeg', quality);
      base64Part = dataUrl.split(',')[1] || '';
      sizeBytes = Math.ceil((base64Part.length * 3) / 4);

      if (sizeBytes <= maxBytes) {
        return { dataUrl, base64Part, sizeBytes };
      }

      quality = Math.max(0.28, quality - 0.11);
      maxDim = Math.max(minDim, Math.round(maxDim * 0.8));
    }
  } finally {
    source.cleanup();
  }

  return { dataUrl, base64Part, sizeBytes };
}

const MAX_BYTES = 148 * 1024; // Strictly under 150 Ko for payment screenshots

export async function compressImageUnder150KB(file: File): Promise<CompressedImageResult> {
  const { dataUrl, sizeBytes } = await compressWithTarget(file, MAX_BYTES, 1280, 400);
  if (sizeBytes > 152 * 1024) {
    throw new Error('La capture reste supérieure à 150 Ko après compression. Essayez une image plus légère.');
  }
  return { dataUrl, sizeBytes };
}

const MAX_CHAT_PHOTO_BYTES = 198 * 1024; // Strictly under 200 Ko

export async function compressPhoto1024Under200KB(
  file: File
): Promise<{ base64: string; mimeType: string; sizeBytes: number }> {
  const { base64Part, sizeBytes } = await compressWithTarget(file, MAX_CHAT_PHOTO_BYTES, 1024, 480);
  if (sizeBytes > 200 * 1024) {
    throw new Error('Cette photo reste trop lourde (plus de 200 Ko). Prends une photo plus nette et cadrée sur l\'exercice.');
  }
  return { base64: base64Part, mimeType: 'image/jpeg', sizeBytes };
}

const MAX_SPONSOR_BYTES = 165 * 1024; // Guarantees dataUrl <= ~225 KB (well within Firestore rules)

export async function compressSponsorImage(file: File): Promise<CompressedImageResult> {
  const { dataUrl, sizeBytes } = await compressWithTarget(file, MAX_SPONSOR_BYTES, 1024, 420);
  if (dataUrl.length > 340000) {
    throw new Error('L\'image reste trop volumineuse après compression. Choisis une image plus légère.');
  }
  return { dataUrl, sizeBytes };
}

export interface ShortVideoResult {
  dataUrl: string;
  sizeBytes: number;
  durationSec: number;
}

const MAX_SHORT_VIDEO_BASE64_CHARS = 540000; // ~395 Ko binary, safe inside 1 MiB Firestore docs even with image

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Impossible de lire la vidéo.'));
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier vidéo.'));
    reader.readAsDataURL(blob);
  });
}

export async function processShortVideo(file: File): Promise<ShortVideoResult> {
  if (!file.type.startsWith('video/')) {
    throw new Error('Sélectionne un fichier vidéo (MP4, WebM ou MOV).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const durationSec = await new Promise<number>((resolve, reject) => {
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        resolve(dur);
      };
      video.onerror = () =>
        reject(new Error('Format vidéo non reconnu par ce navigateur. Utilise un MP4/WebM ou un lien TikTok / YouTube / WhatsApp.'));
      video.src = objectUrl;
    });

    if (durationSec > 15.5) {
      throw new Error(
        `Cette vidéo dure ${Math.round(durationSec)} s. Coupe-la à quelques secondes (15 s max) ou colle un lien TikTok / YouTube / WhatsApp.`
      );
    }

    // If file is already compact enough, convert directly to base64
    if (file.size <= 380 * 1024) {
      const dataUrl = await readBlobAsDataUrl(file);
      if (dataUrl.length <= MAX_SHORT_VIDEO_BASE64_CHARS) {
        return {
          dataUrl,
          sizeBytes: file.size,
          durationSec: Math.max(1, Math.round(durationSec)),
        };
      }
    }

    // Attempt lightweight client-side re-encode at 480px & low bitrate when supported
    if (typeof MediaRecorder !== 'undefined') {
      const mimeCandidate = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
        ? 'video/webm;codecs=vp8'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';

      if (mimeCandidate) {
        const maxDim = 480;
        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 360;
        const scale = Math.min(1, maxDim / Math.max(1, vw, vh));
        const cw = Math.max(160, Math.round((vw * scale) / 2) * 2);
        const ch = Math.max(120, Math.round((vh * scale) / 2) * 2);

        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (ctx && typeof canvas.captureStream === 'function') {
          const stream = canvas.captureStream(18);
          const chunks: BlobPart[] = [];
          const recorder = new MediaRecorder(stream, {
            mimeType: mimeCandidate,
            videoBitsPerSecond: 260000,
          });
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };

          const encodedBlob = await new Promise<Blob>((resolve, reject) => {
            let rafId = 0;
            let stopped = false;

            const stopAll = () => {
              if (stopped) return;
              stopped = true;
              if (rafId) cancelAnimationFrame(rafId);
              if (recorder.state !== 'inactive') recorder.stop();
            };

            recorder.onstop = () => resolve(new Blob(chunks, { type: mimeCandidate }));
            recorder.onerror = () => reject(new Error('Échec de compression vidéo.'));

            const drawFrame = () => {
              if (stopped || video.ended || video.paused) {
                stopAll();
                return;
              }
              ctx.drawImage(video, 0, 0, cw, ch);
              rafId = requestAnimationFrame(drawFrame);
            };

            video.currentTime = 0;
            recorder.start(200);
            void video.play().then(() => {
              drawFrame();
              setTimeout(stopAll, Math.min(15000, Math.ceil((durationSec || 8) * 1000) + 300));
            }).catch((err) => {
              stopAll();
              reject(err);
            });
            video.onended = stopAll;
          });

          const dataUrl = await readBlobAsDataUrl(encodedBlob);
          if (dataUrl.length <= MAX_SHORT_VIDEO_BASE64_CHARS) {
            return {
              dataUrl,
              sizeBytes: encodedBlob.size,
              durationSec: Math.max(1, Math.round(durationSec)),
            };
          }
        }
      }
    }

    throw new Error(
      'Vidéo trop lourde (> 390 Ko). Réduis-la à 4-8 secondes ou colle directement un lien vidéo TikTok / YouTube / WhatsApp.'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
