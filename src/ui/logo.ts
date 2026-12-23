const GLYPHS: Record<string, string[]> = {
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
};

/**
 * Raw weathered concrete-tile pixel wordmark matching the gritty brutalist stairwell aesthetic.
 * Every tile carries individual stone shading, hairline grout, and subtle surface decay.
 */
export function buildGameLogoSvg(compact = false): string {
  const uid = compact ? 'cm' : 'sp';
  const word = 'FREEFALL';
  const tile = 6.2;
  const grout = 1.1;
  const letterGap = 11.5;

  let seed = 48271;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let xOff = 4;
  const cells: string[] = [];

  for (let li = 0; li < word.length; li++) {
    const ch = word[li];
    const rows = GLYPHS[ch];
    if (!rows) continue;

    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        if (rows[r][c] !== '1') continue;

        const rx = xOff + c * (tile + grout);
        const ry = 4 + r * (tile + grout);

        // Organic weathered bone/concrete tone per tile + occasional chipped edge
        const wear = rnd();
        const topLight = 1 - r * 0.032;
        const base = Math.round((152 + wear * 86) * topLight);
        const warmR = Math.min(242, base + 4);
        const warmG = Math.min(238, base + 1);
        const warmB = Math.max(85, base - 9);
        const alpha = wear < 0.07 ? 0.36 : wear < 0.16 ? 0.68 : (0.86 + rnd() * 0.14);

        cells.push(
          `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${tile}" height="${tile}" fill="rgba(${warmR},${warmG},${warmB},${alpha.toFixed(2)})"/>`,
        );

        // Subtle dark weather pit / crack chip on ~22% of tiles
        if (rnd() < 0.22) {
          const cx = rx + rnd() * (tile - 2.4);
          const cy = ry + rnd() * (tile - 2.4);
          const cw = 1.4 + rnd() * 2.2;
          const chH = 1.2 + rnd() * 2.0;
          cells.push(
            `<rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${cw.toFixed(1)}" height="${chH.toFixed(1)}" fill="rgba(8,8,10,${(0.32 + rnd() * 0.36).toFixed(2)})"/>`,
          );
        }
      }
    }
    xOff += 5 * (tile + grout) + letterGap;
  }

  const w = xOff - letterGap + 4;
  const h = 7 * (tile + grout) + 8;

  return `
    <div class="ff-logo-wrap ${compact ? 'compact' : ''}">
      <svg class="ff-logo-svg" viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}" xmlns="http://www.w3.org/2000/svg" aria-label="FREEFALL">
        <defs>
          <filter id="ffGrit_${uid}" x="-4%" y="-6%" width="108%" height="112%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="noise"/>
            <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.28 0" in="noise" result="speck"/>
            <feComposite in="speck" in2="SourceAlpha" operator="in" result="masked"/>
            <feBlend in="SourceGraphic" in2="masked" mode="multiply"/>
          </filter>
        </defs>
        <g filter="url(#ffGrit_${uid})">${cells.join('')}</g>
      </svg>
      ${compact ? '' : '<div class="ff-logo-sub">RUNNER</div>'}
    </div>
  `;
}
