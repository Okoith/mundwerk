// Missing in TypeScript. Safari has it, https://www.w3.org/TR/audio-session/
type AudioSession = { type: 'auto' | 'playback' };
const session = () => (navigator as Navigator & { audioSession?: AudioSession }).audioSession;

const EVERY = 1200;
let sound: AudioContext | undefined;
let bell: ReturnType<typeof setInterval> | undefined;

/** Must be called within a tap, otherwise the iPhone stays silent later. */
export function unlockSound(): void {
  try {
    sound ??= new AudioContext();
    if (sound.state !== 'running') void sound.resume().catch(() => {});
  } catch {
    // Then there is only the display.
  }
}

function strike(): void {
  navigator.vibrate?.([300, 150, 300]);
  if (sound?.state !== 'running') {
    // After another app was open the iPhone has stopped it. Often this works without a tap.
    void sound?.resume().catch(() => {});
    return;
  }
  [880, 1175, 880, 1175].forEach((pitch, index) => {
    const start = sound!.currentTime + index * 0.17;
    const tone = sound!.createOscillator();
    const volume = sound!.createGain();
    tone.type = 'triangle';
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.9, start + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.01, start + 0.16);
    tone.connect(volume).connect(sound!.destination);
    tone.start(start);
    tone.stop(start + 0.17);
  });
}

export function ring(isOn: boolean): void {
  if (isOn === (bell !== undefined)) return;
  const audio = session();
  // Only while it rings, so that music from another app goes on until then.
  if (audio) audio.type = isOn ? 'playback' : 'auto';
  if (isOn) {
    bell = setInterval(strike, EVERY);
    strike();
  } else {
    clearInterval(bell);
    bell = undefined;
    navigator.vibrate?.(0);
  }
}
