export async function compressPhoto(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    throw new Error('Choose a photo such as a JPEG, PNG or WebP.');
  }
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a photo smaller than 20 MB.');
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    try {
      await image.decode();
    } catch (error) {
      throw new Error('This browser could not open the photo. Try a JPEG, PNG or WebP.', { cause: error });
    }
    const canvas = document.createElement('canvas');
    for (const [size, quality] of [[960, 0.78], [720, 0.7], [480, 0.7]]) {
      const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', quality);
      if (photo.startsWith('data:image/jpeg;base64,') && photo.length <= 240000) return photo;
    }
    throw new Error('The photo could not be compressed enough. Try a smaller image.');
  } finally {
    URL.revokeObjectURL(source);
  }
}
