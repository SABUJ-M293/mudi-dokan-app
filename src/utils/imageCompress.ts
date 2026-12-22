/**
 * Compresses an uploaded or camera-captured product image into a lightweight JPEG data URL
 * so it saves instantaneously without bloating localStorage or UI memory.
 */
export function compressProductImageFile(file: File, maxDim = 320, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Empty image data'));
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        try {
          const { width, height } = img;
          if (!width || !height) {
            resolve(rawDataUrl);
            return;
          }
          const scale = Math.min(1, maxDim / Math.max(width, height));
          const targetW = Math.max(1, Math.round(width * scale));
          const targetH = Math.max(1, Math.round(height * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Progressively compresses a data URL image so it stays compact enough for live cloud sync
 * via chunked Firestore note documents (compatible with deployed firestore.rules).
 */
export function compressImageDataUrlForCloudSync(rawDataUrl: string, maxChars = 8400): Promise<string> {
  return new Promise((resolve) => {
    if (!rawDataUrl || !rawDataUrl.startsWith('data:image/')) {
      resolve('');
      return;
    }
    if (rawDataUrl.length <= maxChars) {
      resolve(rawDataUrl);
      return;
    }

    const img = new Image();
    img.onerror = () => resolve('');
    img.onload = () => {
      const { width, height } = img;
      if (!width || !height) {
        resolve('');
        return;
      }
      const attempts: Array<[number, number]> = [
        [128, 0.58],
        [112, 0.5],
        [96, 0.44],
        [80, 0.38],
      ];
      let smallest = rawDataUrl;
      for (const [maxDim, quality] of attempts) {
        try {
          const scale = Math.min(1, maxDim / Math.max(width, height));
          const targetW = Math.max(1, Math.round(width * scale));
          const targetH = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const candidate = canvas.toDataURL('image/jpeg', quality);
          if (candidate.length < smallest.length) {
            smallest = candidate;
          }
          if (candidate.length <= maxChars) {
            resolve(candidate);
            return;
          }
        } catch {
          // try next smaller preset
        }
      }
      resolve(smallest.length <= 9000 ? smallest : '');
    };
    img.src = rawDataUrl;
  });
}
