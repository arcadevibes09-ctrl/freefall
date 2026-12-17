// ---------------------------------------------------------------------------
// WHICH SOUND PLAYS WHEN.   All files live in  public/audio/
//
// 1) GHOST_VOICES  - one list per ghost. The moment THAT ghost appears, one of its
//                    sounds plays (picked at random if you list more than one).
// 2) BACKGROUND    - ambient bits splattered at random places / times / sides.
// 3) IN_DARK       - plays randomly while you are in the dark (no lamp near you).
//
// Easiest way: run  tools/copy-audio.sh  (copies from Downloads and writes manifest.json).
// Any file whose NAME contains  cloak / monk / book  is given to that ghost automatically,
// "indark" goes to IN_DARK, everything else copied goes to BACKGROUND.
// Want exact control? Write the file names in the tables below (they win over the auto rules).
// ---------------------------------------------------------------------------
export type VoiceKind = 'cloak' | 'monk' | 'book';
export interface Snd { file: string; vol?: number; rate?: [number, number] }

export const GHOST_VOICES: Record<VoiceKind, Snd[]> = {
  cloak: [],                                   // e.g. { file: 'cloak-whisper.wav', vol: 0.9 }
  monk: [{ file: 'monk once.mp3', vol: 1.0 }],  // the one you already had
  book: []
};

export const BACKGROUND: Snd[] = [];           // e.g. { file: 'drip.wav', vol: 0.5 }

export const IN_DARK: Snd[] = [{ file: 'indark.wav', vol: 0.7 }];

// timing / loudness (seconds, 0..1)
export const SOUND_TUNE = {
  ghostDelay: 0.12,          // small delay after the ghost shows up
  bgEvery: [8, 20] as [number, number],      // a background sound every X..Y seconds
  bgVolume: 0.38,
  darkEvery: [14, 34] as [number, number],   // indark.wav every X..Y seconds while in the dark
  darkFirst: [5, 12] as [number, number],    // first one after entering the dark
  darkVolume: 1.0,
  panSpread: 0.85            // how far left/right a sound can sit (0..1)
};

// files the game already loads for its own effects (never put in the background pool)
export const BASE_FILES = [
  'footstep-single.mp3', 'heartbeat-single.mp3', 'collision with wall once.mp3',
  'body-fall once.mp3', 'monk once.mp3', 'horror-breath single.mp3', 'slide.mp3', 'jumplanding.mp3'
];
