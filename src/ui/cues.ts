export type CueKind = '' | 'legend' | 'left' | 'right' | 'up' | 'down' | 'dodge';

export const ARROW_SVG: Record<Exclude<CueKind, '' | 'legend'>, string> = {
  left:  '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none"><path class="chev-tick" d="M29 18H22"/><path class="chev-tail" d="M24 9L15 18L24 27"/><path class="chev-lead" d="M17 9L8 18L17 27"/></svg>',
  right: '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none"><path class="chev-tick" d="M7 18H14"/><path class="chev-tail" d="M12 9L21 18L12 27"/><path class="chev-lead" d="M19 9L28 18L19 27"/></svg>',
  up:    '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none"><path class="chev-tick" d="M18 29V22"/><path class="chev-tail" d="M9 24L18 15L27 24"/><path class="chev-lead" d="M9 17L18 8L27 17"/></svg>',
  down:  '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none"><path class="chev-tick" d="M18 7V14"/><path class="chev-tail" d="M9 12L18 21L27 12"/><path class="chev-lead" d="M9 19L18 28L27 19"/></svg>',
  dodge: '<svg class="ff-cue-svg" viewBox="0 0 36 36" fill="none"><path class="chev-tick" d="M18 10V26"/><path class="chev-tail" d="M12 12L6 18L12 24"/><path class="chev-lead" d="M24 12L30 18L24 24"/></svg>',
};
