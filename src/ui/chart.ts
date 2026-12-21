// Gezeichnete Titelkarte, keine Simulation. Alle Bildzeichen stammen aus Kenneys Cartography Pack.
const stamp = (name: string, x: number, y: number, size: number) =>
  `<image href="./kenney/chart/${name}.png" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`;

const grove = (x: number, y: number, count: number) =>
  Array.from({ length: count }, (_, i) =>
    stamp(i % 3 ? 'treePines' : 'treePinesSmall', x + (i % 4) * 34 + 14 * Math.sin(i * 5), y + Math.floor(i / 4) * 33 + 8 * Math.cos(i * 7), 36 + i % 4 * 3)
  ).join('');

const port = (x: number, y: number, name: string, landmark: string) => `
  <g transform="translate(${x} ${y})">
    ${stamp('house', -41, -14, 33)}${stamp(landmark, 0, -30, 66)}${stamp('houseViking', 44, -15, 34)}
    <path d="M-59 2Q-8 -3 59 2M-44 6L34 5" stroke="#573a24" stroke-width="1.8" fill="none"/>
    <text y="35" class="town">${name}</text>
  </g>`;

// Die Schlei mündet zwischen den beiden Ufern in die Ostsee.
export const chart = `<svg class="chart" aria-hidden="true" viewBox="0 0 960 850" preserveAspectRatio="xMidYMid slice">
  <defs>
    <path id="coast" d="M-400 -500H565L548 44 578 80 582 135 628 176 639 224 682 257 690 302 649 299 625 281 594 289 571 334 539 348 507 385 518 402 504 424 463 426 426 459 378 471 368 500 403 516 399 535 339 548 301 541 242 577 233 605 165 628 136 609 90 613 32 659 -40 652 -400 765Z
    M-400 882L13 749 73 694 117 676 140 683 174 717 214 691 258 699 294 661 333 653 361 616 411 587 447 533 431 503 485 482 536 451 558 413 552 386 580 359 613 346 620 315 682 326 737 364 724 414 745 478 765 520 812 556 841 613 830 654 770 697 750 738 712 773 633 801 476 840 521 900 502 1380H-400Z"/>
    <pattern id="waves" width="93" height="62" patternUnits="userSpaceOnUse">
      <path d="M0 10q8 6 16 0q8 6 16 0m18 27q8 6 16 0q8 6 16 0M12 17q6 4 12 0" fill="none" stroke="#f8efc5" opacity=".23" stroke-width="1.3"/>
    </pattern>
    <pattern id="fields" width="6" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
      <path d="M0 0V7" stroke="#76501b" opacity=".18" stroke-width="1"/>
    </pattern>
    <radialGradient id="land"><stop stop-color="#f8e9be"/><stop offset=".76" stop-color="#e6cc92"/><stop offset="1" stop-color="#c5a468"/></radialGradient>
    <linearGradient id="sea" x1="0" x2="1" y1="0" y2=".5"><stop stop-color="#71a7a4"/><stop offset="1" stop-color="#306577"/></linearGradient>
  </defs>
  <rect x="-500" y="-500" width="2100" height="2000" fill="url(#sea)"/>
  <rect x="-500" y="-500" width="2100" height="2000" fill="url(#waves)"/>
  <g stroke-linejoin="round" fill="none">
    <use href="#coast" stroke="#efdcb1" stroke-width="37" opacity=".2"/>
    <use href="#coast" stroke="#f6e8c1" stroke-width="20" opacity=".4"/>
    <use href="#coast" stroke="#184350" stroke-width="6"/>
    <use href="#coast" fill="url(#land)" stroke="#ffe3a3" stroke-width="2"/>
    <use href="#coast" fill="url(#fields)"/>
  </g>
  <g stroke="#784f28" stroke-width="1" opacity=".24" fill="none">
    <path d="M-30 306L919 86M40 676L800 95M15 57L810 755M122 0L850 511M263 847L890 15M-25 375L919 655"/>
    <circle cx="780" cy="155" r="119"/><circle cx="780" cy="155" r="130"/>
  </g>
  <g stroke="#974229" stroke-width="3" stroke-linecap="round" stroke-dasharray="3 9" fill="none">
    <path d="M-60 228Q98 229 152 329M253 356Q334 400 391 330M215 415Q231 447 258 463M388 294Q343 220 372 160M366 44L339 -15M123 364L50 446 -46 461M537 591Q546 615 565 634M602 705L650 709"/>
  </g>
  <g opacity=".65">${grove(4, 76, 11)}${grove(460, 108, 6)}${grove(45, 490, 9)}${grove(296, 297, 3)}
    ${grove(292, 760, 12)}${grove(624, 509, 6)}${grove(167, 130, 5)}</g>
  ${port(190, 369, 'Süderbrarup', 'mill')}${port(450, 323, 'Kappeln', 'church')}
  ${port(313, 478, 'Arnis', 'houses')}${port(372, 112, 'Gelting', 'castleWide')}
  ${stamp('lighthouse', 656, 262, 48)}${stamp('houses', 512, 571, 58)}${stamp('mill', 681, 688, 51)}
  <text x="237" y="246" class="region">Angeln</text>
  <text x="537" y="682" class="region" transform="rotate(-16 537 682)">Schwansen</text>
  <text x="293" y="618" class="sea-label" transform="rotate(-24 293 618)">Schlei</text>
  <g class="sea-ink">
    <g transform="translate(786 159)">
      <circle r="77"/><circle r="72"/><circle r="62" stroke-dasharray="1 5" stroke-width="6"/>
      <path d="M-100 0H100M0 -100V100M-61 -61L61 61M61 -61L-61 61"/>
      ${stamp('compass', 0, 0, 117)}
      <text y="-104">N</text><text x="111" y="6">O</text><text y="121">S</text><text x="-113" y="6">W</text>
    </g>
    <g class="vessel">${stamp('ship', 823, 374, 100)}${stamp('textureWater', 823, 441, 77)}</g>
    <text x="831" y="488" class="sea-label">Ostsee</text>
  </g>
</svg>`;
