export const questionImageTypes = ["image/png", "image/jpeg", "image/webp"];
export const maxQuestionImageBytes = 5 * 1024 * 1024;
export const maxQuestionImages = 4;

export function validateImages(files, count) {
  if (count > maxQuestionImages) return "Add up to 4 images.";
  if (files.some(file => !questionImageTypes.includes(file.type))) return "Use PNG, JPG or WebP images.";
  if (files.some(file => !file.size || file.size > maxQuestionImageBytes)) return "Each image must be 5 MB or smaller.";
  return "";
}

// Replacement always drops the old URL and upload metadata, including the
// provider's asset id. Keep the description editable in its original slot.
export function replaceImage(images, index, file) {
  return images.map((image, i) => i === index
    ? { file, id: crypto.randomUUID(), altText: image.altText || "" }
    : image);
}

export function imagePoint(pointer, rect) {
  const percent = fraction => Math.max(0, Math.min(100, fraction * 100));
  return {
    x: percent((pointer.clientX - rect.left) / rect.width),
    y: percent((pointer.clientY - rect.top) / rect.height),
  };
}

export function cropEdges(a, b) {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}

export function cropPixels(edges, width, height) {
  const x = Math.round(width * edges.left / 100);
  const y = Math.round(height * edges.top / 100);
  const w = Math.round(width * edges.right / 100) - x;
  const h = Math.round(height * edges.bottom / 100) - y;
  return { x, y, w, h };
}

export async function cropImageFile(source, edges) {
  const { x, y, w, h } = cropPixels(edges, source.naturalWidth, source.naturalHeight);
  if (w < 2 || h < 2) throw new Error("Select a larger area.");
  // Bound mobile memory before allocating a canvas, even for highly compressed images.
  if (w * h > 16000000 || w > 8192 || h > 8192) throw new Error("Select a smaller area or resize the source image.");
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to crop this image. Try a smaller area.");
    context.drawImage(source, x, y, w, h, 0, 0, w, h);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob?.size || blob.size > maxQuestionImageBytes) throw new Error("The crop exceeds 5 MB. Select a smaller area.");
    return new File([blob], "question-crop.png", { type: "image/png" });
  } finally {
    canvas.width = canvas.height = 0;
  }
}
