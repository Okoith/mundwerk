import { DRAFT_DAYS } from '../../../shared/draft.ts';
import { finished, transact } from '../database.ts';

// A database of its own, so that nothing about the photos has to change.
const RECORDINGS = { name: 'mundwerk-aufnahmen', stores: ['aufnahmen', 'stuecke'] };

/** A recording that the server has not confirmed yet. */
export interface RecordingInfo {
  /** Becomes the id of the draft and later of the recipe, so that sending twice does no harm. */
  id: string;
  userId: string;
  type: string;
  startedAt: number;
  seconds: number;
}

export interface Recording extends RecordingInfo {
  audio: Blob;
}

/**
 * Adds a piece. Every few seconds one is saved together with the length so far, so a
 * phone that dies loses only the last moments.
 */
export async function keepPiece(info: RecordingInfo, index: number, piece: Blob): Promise<void> {
  // Outside of the transaction, which would end while waiting. Plain bytes, because
  // Safari has lost files in its database before.
  const bytes = await piece.arrayBuffer();
  await transact(RECORDINGS, 'readwrite', async (recordings, pieces) => {
    recordings!.put(info, info.id);
    await finished(pieces!.put(bytes, [info.id, index]));
  });
}

const all = () => transact(RECORDINGS, 'readonly', (recordings) => finished(recordings!.getAll())) as Promise<RecordingInfo[]>;

/** The unsent recording of an account. Nobody sees the one of someone else on the same phone. */
export async function findRecordingInfo(userId: string): Promise<RecordingInfo | undefined> {
  try {
    const infos = await all();
    for (const { id, startedAt } of infos) {
      if (startedAt < Date.now() - DRAFT_DAYS * 24 * 60 * 60 * 1000) await forgetRecording(id);
    }
    return infos.filter((info) => info.userId === userId).sort((a, b) => b.startedAt - a.startedAt)[0];
  } catch {
    return undefined;
  }
}

export async function findRecording(userId: string): Promise<Recording | undefined> {
  const info = await findRecordingInfo(userId);
  if (!info) return undefined;
  try {
    const range = IDBKeyRange.bound([info.id], [info.id, []]);
    const pieces = await transact(RECORDINGS, 'readonly', (_, stored) => finished(stored!.getAll(range)));
    return { ...info, audio: new Blob(pieces as ArrayBuffer[], { type: info.type }) };
  } catch {
    return undefined;
  }
}

export async function forgetRecording(id: string): Promise<void> {
  try {
    await transact(RECORDINGS, 'readwrite', async (recordings, pieces) => {
      recordings!.delete(id);
      await finished(pieces!.delete(IDBKeyRange.bound([id], [id, []])));
    });
  } catch {
    // Then it is offered again. Better than the other way round.
  }
}
