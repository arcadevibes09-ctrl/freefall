/** Minimal dark-slate gradient Play button with a matte light-grey triangle and crimson-sliced right tip. */
export function buildPlayBtnHtml(): string {
  return `
    <button type="button" class="ff-play-btn" aria-label="Play">
      <svg viewBox="0 0 80 80" width="76" height="76" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="ffPlayDisc" x1="22%" y1="4%" x2="74%" y2="96%">
            <stop offset="0%" stop-color="#545965"/>
            <stop offset="52%" stop-color="#292d36"/>
            <stop offset="100%" stop-color="#0b0d12"/>
          </linearGradient>
          <clipPath id="ffTriClip">
            <path d="M 28.5 20.5 L 59.5 40 L 28.5 59.5 Z"/>
          </clipPath>
        </defs>

        <circle cx="40" cy="40" r="38" fill="url(#ffPlayDisc)"/>

        <g clip-path="url(#ffTriClip)">
          <path d="M 28.5 20.5 L 59.5 40 L 28.5 59.5 Z" fill="#cfd5dc"/>
          <path d="M 52.5 32 L 64 32 L 64 51 L 45 51 Z" fill="#ef4749"/>
        </g>
      </svg>
    </button>`;
}
