import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits, nobody can guess that. Therefore a fast hash is enough. */
export const createToken = () => randomBytes(32).toString('base64url');

/** Only this goes into the database. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
