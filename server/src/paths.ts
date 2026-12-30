import path from 'node:path';

// Shared by the server and the backup tools, so both always agree on the layout.
export const DB_FILE = 'mundwerk.db';
export const IMAGES_DIR = 'images';

export const dbPath = (dir: string) => path.join(dir, DB_FILE);
export const imagesPath = (dir: string) => path.join(dir, IMAGES_DIR);
