import { useState } from 'react';
import plate from '../assets/teller.svg';
import { photoUrl } from '../photos.ts';

interface CoverProps {
  imageId: string | null;
  /** For lists, where a smaller file is enough. */
  small?: boolean;
  alt?: string;
  className: string;
}

/** The cover of a recipe, cut to its middle. An empty plate without a photo or without a network. */
export function Cover({ imageId, small = false, alt = '', className }: CoverProps) {
  const [broken, setBroken] = useState('');
  const look = `w-full object-cover ${className}`;
  if (!imageId || broken === imageId) return <img src={plate} alt="" className={look} />;
  return <img src={photoUrl(imageId, small)} alt={alt} loading={small ? 'lazy' : undefined} onError={() => setBroken(imageId)} className={look} />;
}
