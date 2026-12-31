import { type ReactNode, useRef, useState } from 'react';
import plate from '../assets/teller.svg';
import { CameraIcon, PictureIcon } from '../components/icons.tsx';
import { FormError } from '../components/fields.tsx';
import { photoUrl } from '../photos.ts';
import type { Photo } from './form.ts';
import type { UploadState, Uploads } from './usePhotoUploads.ts';

// Chrome on newer Android versions offers only the gallery for a normal photo field, so
// the camera gets a button of its own there. The iPhone asks by itself.
const isAndroid = /Android/.test(navigator.userAgent);
// Without HEIC in the list the iPhone hands over a JPEG. Android would hide such photos
// instead, there it is better to choose one and be told what to do.
const accept = isAndroid ? 'image/*' : 'image/jpeg,image/png,image/webp';

interface PhotoFieldProps {
  /** "Titelbild", "Foto zu Schritt 2" */
  label: string;
  photo: Photo | null;
  uploads: Uploads;
  onPick(file: File): void;
  onRemove(): void;
}

/** The photo with everything one can do to it. Nothing without a photo. */
export function PhotoView({ label, photo, uploads, onPick, onRemove }: PhotoFieldProps & { photo: Photo }) {
  const state = uploads.states.get(photo.key);
  const url = photo.imageId ? photoUrl(photo.imageId) : uploads.preview(photo.key);
  return (
    <div>
      <Picture key={url} url={url} label={label} />
      {photo.imageId ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <PickButtons label={`${label} ersetzen`} text="Ersetzen" onPick={onPick} />
          <SmallButton onClick={onRemove} label={`${label} entfernen`}>
            Entfernen
          </SmallButton>
        </div>
      ) : (
        <UploadBar label={label} state={state ?? { progress: 0 }} onRetry={() => uploads.retry(photo.key)} onRemove={onRemove} />
      )}
    </div>
  );
}

function Picture({ url, label }: { url: string | undefined; label: string }) {
  // Some formats can be uploaded but not shown, and offline nothing arrives.
  const [broken, setBroken] = useState(false);
  if (!url || broken) return <img src={plate} alt="" className="h-47.5 w-full rounded-[20px] object-cover opacity-60" />;
  return <img src={url} alt={label} onError={() => setBroken(true)} className="h-47.5 w-full rounded-[20px] object-cover" />;
}

function UploadBar({ label, state, onRetry, onRemove }: { label: string; state: UploadState; onRetry(): void; onRemove(): void }) {
  if (state.error !== undefined) {
    return (
      <div className="mt-2">
        <FormError message={state.error} />
        <div className="mt-2 flex flex-wrap gap-2">
          <SmallButton onClick={onRetry} label={`${label} noch einmal hochladen`}>
            Noch einmal versuchen
          </SmallButton>
          <SmallButton onClick={onRemove} label={`${label} entfernen`}>
            Entfernen
          </SmallButton>
        </div>
      </div>
    );
  }
  const percent = Math.round(state.progress * 100);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-32 flex-1">
        <p className="text-[15px]">{percent < 100 ? `Foto lädt hoch, ${percent} %` : 'Foto wird verarbeitet …'}</p>
        <div
          role="progressbar"
          aria-label={`${label} hochladen`}
          aria-valuenow={percent}
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-linie"
        >
          <div className="h-full rounded-full bg-oliv" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <SmallButton onClick={onRemove} label={`${label}: Hochladen abbrechen`}>
        Hochladen abbrechen
      </SmallButton>
    </div>
  );
}

interface PickButtonsProps {
  label: string;
  text: string;
  look?: 'dark' | 'quiet';
  /** Several at once from the gallery. Each of them is handed over on its own. */
  multiple?: boolean;
  onPick(file: File): void;
}

/** One button, or two where the browser does not ask for camera or gallery itself. */
export function PickButtons({ label, text, look = 'quiet', multiple = false, onPick }: PickButtonsProps) {
  return (
    <>
      <PickButton label={label} look={look} multiple={multiple} onPick={onPick}>
        {isAndroid ? <PictureIcon size={20} /> : <CameraIcon size={20} />}
        {text}
      </PickButton>
      {isAndroid && (
        <PickButton label={`${label}, mit der Kamera`} look={look} camera onPick={onPick}>
          <CameraIcon size={20} />
          Kamera
        </PickButton>
      )}
    </>
  );
}

const looks = {
  dark: 'bg-oliv text-creme',
  quiet: 'bg-salbei text-oliv-dunkel',
};

function PickButton({ label, look, camera, multiple = false, onPick, children }: Omit<PickButtonsProps, 'text' | 'look'> & { look: 'dark' | 'quiet'; camera?: boolean; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <SmallButton label={label} look={look} data-pick-photo onClick={() => input.current?.click()}>
        {children}
      </SmallButton>
      <input
        ref={input}
        type="file"
        hidden
        aria-hidden="true"
        accept={accept}
        multiple={multiple}
        capture={camera ? 'environment' : undefined}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Otherwise choosing the same photo again would not count as a change.
          event.target.value = '';
          for (const file of files) onPick(file);
        }}
      />
    </>
  );
}

function SmallButton({ label, look = 'quiet', onClick, children, ...rest }: { label: string; look?: 'dark' | 'quiet'; onClick(): void; children: ReactNode; 'data-pick-photo'?: true }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      {...rest}
      className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-[14px] px-3.5 text-[15px] font-extrabold ${looks[look]}`}
    >
      {children}
    </button>
  );
}

/** The cover, with an empty plate as long as there is none. */
export function CoverField(props: PhotoFieldProps) {
  const { photo, onPick } = props;
  if (photo) return <PhotoView {...props} photo={photo} />;
  return (
    <div className="relative">
      <img src={plate} alt="" className="h-47.5 w-full rounded-[20px] object-cover" />
      <div className="absolute bottom-2.5 left-2.5 flex flex-wrap gap-2">
        <PickButtons label="Titelbild auswählen" text="Eigenes Foto" look="dark" onPick={onPick} />
      </div>
    </div>
  );
}
