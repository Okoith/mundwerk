import path from 'node:path';

// Shared by the server and the backup tools, so both always agree on the layout.
export const DB_FILE = 'mundwerk.db';
export const IMAGES_DIR = 'images';
// Beside the images, so that the backup never sees half a file.
const UPLOADS_DIR = 'uploads';
// Not part of the backup. They are only needed until a draft is saved.
const RECORDINGS_DIR = 'recordings';

export const dbPath = (dir: string) => path.join(dir, DB_FILE);
export const uploadsPath = (dir: string) => path.join(dir, UPLOADS_DIR);
export const imagesPath = (dir: string) => path.join(dir, IMAGES_DIR);
export const recordingsPath = (dir: string) => path.join(dir, RECORDINGS_DIR);
