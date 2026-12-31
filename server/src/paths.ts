import path from 'node:path';

// Shared by the server and the backup tools, so both always agree on the layout.
export const DB_FILE = 'mundwerk.db';
export const IMAGES_DIR = 'images';
// Beside the images, so that the backup never sees half a file.
const UPLOADS_DIR = 'uploads';
// Not part of the backup. They are only needed until a draft is saved.
const RECORDINGS_DIR = 'recordings';
const DRAFT_PHOTOS_DIR = 'draft-photos';
// Below the images, so that the backup has them.
const ORIGINALS_DIR = 'originals';

export const dbPath = (dir: string) => path.join(dir, DB_FILE);
export const uploadsPath = (dir: string) => path.join(dir, UPLOADS_DIR);
export const imagesPath = (dir: string) => path.join(dir, IMAGES_DIR);
export const originalsPath = (dir: string) => path.join(imagesPath(dir), ORIGINALS_DIR);
export const draftPhotosPath = (dir: string) => path.join(dir, DRAFT_PHOTOS_DIR);
export const recordingsPath = (dir: string) => path.join(dir, RECORDINGS_DIR);
