// Figuren für die Agenten-Schilder: knuffige Pixel-Wesen auf einem 24er-Raster (2 px pro Pixel).
// Alle teilen denselben runden Körper mit Pausbäckchen; Klischee-Kostüm und Requisit zeigen den Beruf:
// Leitung Krone + Zepter, Design Baskenmütze + Ringelshirt + Palette, Code Kapuzenpulli + Brille + Kaffee + Laptop,
// SEO Detektivhut + Lupe + Ranking-Balken, Redaktion Dutt + Lesebrille + Notizblock,
// Research Wuschelhaar + Laborkittel + Kolben + Glühbirne, QA Bauhelm + Warnweste + Klemmbrett + Käfer,
// Video Kopfhörer + Filmklappe mit Akzent-Streifen (klappt bei der Arbeit auf und zu).
// Farben kommen über Klassen aus styles.css („Figuren“): b = Agentenfarbe, s = Schatten, l = Licht,
// r = Bäckchen, k = Tinte, dazu App-Farben (w, m, y, p, o, g, c, a, e).
// Zustände: ruhig (blinzelt, schaut sich um), .active (Freudengesicht, Requisit läuft), .waiting (große Augen, „!“).
(() => {
  // Pixelzeilen ab Zeile y0 in Pfade umrechnen; gleiche Zeichen werden zu einem Pfad.
  const px = (rows, y0 = 0) => {
    const by = {};
    rows.forEach((row, j) => {
      for (let x = 0; x < row.length;) {
        const c = row[x];
        if (c === '.') { x++; continue; }
        let n = 1;
        while (row[x + n] === c) n++;
        (by[c] ??= []).push(`M${x} ${y0 + j}h${n}v1h-${n}z`);
        x += n;
      }
    });
    return Object.entries(by).map(([c, d]) => `<path class="${c}" d="${d.join('')}"/>`).join('');
  };
  const g = (cls, y0, rows) => `<g class="${cls}">${px(rows, y0)}</g>`;

  // Runder Mochi-Körper mit Füßchen und Bäckchen.
  const BODY = g('av-body', 8, [
    '........bbbbbbbb........',
    '......bbbbbbbbbbbb......',
    '.....bllbbbbbbbbbbb.....',
    '....bllbbbbbbbbbbbbb....',
    '....blbbbbbbbbbbbbbb....',
    '....bbbbbbbbbbbbbbbb....',
    '....bbbbbbbbbbbbbbbs....',
    '....bbbbbbbbbbbbbbbs....',
    '....bbbbbbbbbbbbbbbs....',
    '....sbbbbbbbbbbbbbss....',
    '.....sbbbbbbbbbbbss.....',
    '......ssssssssssss......',
    '.......sss....sss.......',
  ]);
  const CHEEKS = g('av-cheeks', 14, ['......rr........rr......']);
  const ARMS = `${g('av-arm fa', 15, ['..bb................bb..', '..ss................ss..'])}${g('av-arm fb', 11, ['..bb................bb..', '..ss................ss..'])}`;

  // Gesichter: ruhig (Augen mit Glanzpunkt + Lächeln), bei der Arbeit (^^ + offener Mund), wartend (große Augen + o).
  const EYES = g('av-eyes', 12, ['........wk....wk........', '........kk....kk........']);
  const SMILE = g('', 15, ['..........k..k..........', '...........kk...........']);
  const HAPPY_EYES = g('', 12, ['........kk....kk........', '.......k..k..k..k.......']);
  const OPEN_MOUTH = g('', 15, ['..........kkkk..........', '..........krrk..........', '...........kk...........']);
  const O_MOUTH = g('', 15, ['...........kk...........', '...........kk...........']);
  const FACE = {
    idle: `<g class="av-idle">${EYES}${SMILE}</g>`,
    work: `<g class="av-work">${HAPPY_EYES}${OPEN_MOUTH}</g>`,
    wait: `<g class="av-wait">${g('', 11, ['.......www....www.......', '.......wkw....wkw.......', '.......www....www.......'])}${O_MOUTH}</g>`,
  };
  const face = (f = {}) => `${f.idle ?? FACE.idle}${f.work ?? FACE.work}${f.wait ?? FACE.wait}`;
  // Augen hinter Brillengläsern (2×2-Fenster): nur die Augen tauschen, Münder bleiben.
  const lensFace = (idle, work, wait, still = true) => face({
    idle: `<g class="av-idle">${g(`av-eyes${still ? ' av-still' : ''}`, 12, idle)}${SMILE}</g>`,
    work: `<g class="av-work">${g('', 12, work)}${OPEN_MOUTH}</g>`,
    wait: `<g class="av-wait">${g('', 12, wait)}${O_MOUTH}</g>`,
  });

  const BUBBLE = g('av-bubble', 0, ['.aa', '.aa', '.aa', '.aa', '...', '.aa']);

  const wrap = (cls, color, inner, { arms = true, body = BODY, back = '', wave = false } = {}) => `
    <svg class="av av-${cls}${wave ? ' av-wave' : ''}" viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true" style="--av-c:${color}">
      <rect class="av-shadow" x="5" y="21" width="14" height="1"/>
      <g class="av-bob">${back}${arms ? ARMS : ''}${body}${CHEEKS}${inner}</g>
      ${BUBBLE}
    </svg>`;

  // Zepter der Leitung: kleines Goldkreuz mit rotem Stein auf einem Goldstab, links neben dem Arm.
  const SCEPTER = ['.y......................', 'yey.....................', '.y......................',
    ...Array(8).fill('.y......................')];

  const FIGURES = {
    // Leitung: Krone mit Edelsteinen, goldenes Zepter in der Hand (hebt es beim Winken mit an), Funkeln bei der Arbeit.
    // Das Zepter trägt die Klassen der Arme (av-arm fa/fb), damit es überall genau mit ihnen wechselt (auch im Spiel).
    claude: () => wrap('claude', 'var(--accent)', `
      ${face()}
      ${g('av-hat', 3, [
        '........y..yy..y........',
        '........yy.yy.yy........',
        '........yyyyyyyy........',
        '........yypyycyy........',
        '........yyyyyyyy........',
      ])}
      ${g('av-fx fa', 1, ['..y.................y...', '.yyy....................', '..y.....................'])}
      ${g('av-fx fb', 2, ['.....................y..', '....................yyy.', '.....................y..'])}
      ${g('av-arm av-scepter fa', 8, SCEPTER)}
      ${g('av-arm av-scepter fb', 4, SCEPTER)}`, {
      wave: true,
    }),

    // Design: rote Baskenmütze, Ringelshirt, Farbpalette links, Pinsel rechts, Farbkleckse bei der Arbeit.
    design: () => wrap('design', 'var(--c-purple)', `
      ${g('av-stripes', 16, ['....wwwwwwwwwwwwwwww....', '........................', '.....wwwwwwwwwwwwww.....'])}
      ${face()}
      ${g('av-hat', 4, [
        '...........e............',
        '........eeeeee..........',
        '......eeeeeeeeee........',
        '.....eeeeeeeeeeeeee.....',
      ])}
      ${g('av-palette', 13, ['.oo.', 'oeoc', 'oyoo', '.oo.'])}
      ${g('av-prop fa', 10, [
        '.......................p',
        '.......................p',
        '......................w.',
        '.....................w..',
        '....................w...',
      ])}
      ${g('av-prop fb', 13, ['....................wwpp'])}
      ${g('av-fx fa', 3, ['.....................c..', '........................', '......................y.'])}
      ${g('av-fx fb', 2, ['....................p...', '........................', '.......................c'])}`),

    // Code: Kapuzenpulli (ohne Kordeln: die lasen sich wie Zähne), Nerdbrille, Kaffeetasse; bei der Arbeit Laptop und Bildschirmleuchten in der Brille.
    code: () => wrap('code', 'var(--c-blue)', `
      ${g('av-hood', 7, [
        '........ssssssss........',
        '......ssssssssssss......',
        '.....ss..........ss.....',
        '....ss............ss....',
        '....s..............s....',
        '....s..............s....',
        '....s..............s....',
        '....s..............s....',
        '....s..............s....',
        '....s..............s....',
      ])}
      ${lensFace(
        ['........wk....wk........', '........kk....kk........'],
        ['........cc....cc........', '........cc....cc........'],
        ['........ww....ww........', '.........k....k.........'],
      )}
      ${g('av-glasses', 11, [
        '.......wwww..wwww.......',
        '.......w..wwww..w.......',
        '.......w..w..w..w.......',
        '.......wwww..wwww.......',
      ])}
      ${g('av-mug', 14, ['wow', 'www', 'www', 'www'])}
      ${g('av-steam fa', 11, ['.m..', 'm...', '.m..'])}
      ${g('av-steam fb', 11, ['m...', '.m..', 'm...'])}
      ${g('av-laptop', 18, [
        '.......mmmmmmmmmm.......',
        '.......mmmmccmmmm.......',
        '.......mmmmmmmmmm.......',
        '......wwwwwwwwwwww......',
      ])}`),

    // SEO: Detektivhut und Lupe; bei der Arbeit wandert die Lupe übers Gesicht, die Ranking-Balken wachsen.
    seo: () => wrap('seo', 'var(--c-green)', `
      ${face()}
      ${g('av-hat', 4, [
        '..........oooo..........',
        '.........oooooo.........',
        '........oyyyyyyo........',
        '.....oooooooooooooo.....',
      ])}
      ${g('av-lens', 9, [
        '...................www..',
        '..................w...w.',
        '..................wc..w.',
        '..................w...w.',
        '...................www..',
        '.....................m..',
        '......................m.',
        '.......................m',
      ])}
      ${g('av-fx fa', 6, ['........', '........', '..y.....', 'y.y.....'])}
      ${g('av-fx fb', 4, ['...a....', '..aaa...', '....y...', '..y.y...', 'y.y.y...', 'y.y.y...'])}`),

    // Redaktion (rosa, damit sie sich klar von der orangen Leitung abhebt): Dutt mit Bleistift, halbe Lesebrille auf der Nase, Notizblock und Stift.
    redaktion: () => wrap('redaktion', 'var(--c-pink)', `
      ${face()}
      ${g('av-hat', 1, [
        '................p.......',
        '..........oooo.w........',
        '.........ooooow.........',
        '.........oooooo.........',
        '..........oooo..........',
        '.......oooooooooo.......',
        '......oooooooooooo......',
        '......oooooooooooo......',
        '.....oo..........oo.....',
        '....oo............oo....',
      ])}
      ${g('av-glasses', 13, ['.......w..wwww..w.......', '........ww....ww........'])}
      ${g('av-pad', 12, ['www', 'www', 'www', 'www', 'www', 'www'])}
      ${g('av-lines', 13, ['mm.'])}
      ${g('av-lines l2', 15, ['m..'])}
      ${g('av-prop fa', 11, [
        '.......................p',
        '......................w.',
        '.....................w..',
        '....................k...',
      ])}
      ${g('av-prop fb', 13, ['.......................p', '...................kwww.'])}`),

    // Research: Wuschelhaar, runde Brille, Laborkittel, Kolben; bei der Arbeit geht die Glühbirne an.
    research: () => wrap('research', 'var(--c-cyan)', `
      ${g('av-coat', 15, [
        '....wwww........wwww....',
        '....wwwww......wwwww....',
        '....wwwwww....wwwwww....',
        '.....wwwww....wwwww.....',
        '......wwww....wwww......',
      ])}
      ${lensFace(
        ['........ww....ww........', '........kk....kk........'],
        ['........kk....kk........', '........ww....ww........'],
        ['........wk....wk........', '........ww....ww........'],
      )}
      ${g('av-glasses', 11, [
        '........ww....ww........',
        '.......w..wwww..w.......',
        '.......w..w..w..w.......',
        '........ww....ww........',
      ])}
      ${g('av-hat', 3, [
        '....m...m....m....m.....',
        '.....mm.mmm.mmm..mm.m...',
        '...m.mmmmmmmmmmmmmmmm...',
        '..mmmmmmmmmmmmmmmmmmmm..',
        '..mmmm.m.m....m.m.mmmm..',
        '.mmm................mmm.',
        'mm....................mm',
        '.m....................m.',
      ])}
      ${g('av-flask', 11, [
        '....................ww..',
        '....................ww..',
        '...................wggw.',
        '..................wggggw',
        '..................wwwwww',
      ])}
      ${g('av-fx fa', 8, ['.....................g..', '........................', '....................g...'])}
      ${g('av-fx fb', 7, ['....................g...', '........................', '.....................g..'])}
      ${g('av-bulb', 0, ['....................mm..', '...................mmmm.', '...................mmmm.', '....................mm..', '....................ww..'])}`),

    // QA: Bauhelm mit Lampe, Warnweste, Klemmbrett mit Haken; ein Käfer krabbelt herum.
    qa: () => wrap('qa', 'var(--c-red)', `
      ${g('av-vest', 15, [
        '....yyy..........yyy....',
        '....www..........www....',
        '....yyy..........yyy....',
        '.....yy..........yy.....',
      ])}
      ${face()}
      ${g('av-hat', 4, [
        '..........yyyy..........',
        '........yyyyyyyy........',
        '.......yyyywwyyyy.......',
        '....yyyyyyyyyyyyyyyy....',
      ])}
      ${g('av-board', 11, ['.mm.', 'wwww', 'wwww', 'wwww', 'wwww', 'wwww', 'oooo'])}
      ${g('av-tick t1', 14, ['g...'])}
      ${g('av-tick t2', 15, ['.g..'])}
      ${g('av-tick t3', 14, ['..g.'])}
      ${g('av-tick t4', 13, ['...g'])}
      ${g('av-bug', 18, ['....................g.g.', '....................ggg.', '...................g.g.g'])}`),

    // Video (indigo): Kopfhörer mit orangen Polstern, Filmklappe in der Hand; bei der Arbeit klappt sie.
    video: () => wrap('video', 'var(--c-indigo)', `
      ${face()}
      ${g('av-hat', 5, [
        '.........kkkkkk.........',
        '.......kkmmmmmmkk.......',
        '......km........mk......',
        '.....km..........mk.....',
        '....kkk..........kkk....',
        '....kok..........kok....',
        '....kok..........kok....',
        '....kkk..........kkk....',
      ])}
      ${g('av-prop fa', 12, [
        '..................wwaaww',
        '..................waawwa',
        '..................kkkkkk',
        '..................waawwa',
        '..................mmmmmm',
        '..................mwwwwm',
        '..................mmmmmm',
        '..................mwwmmm',
        '..................mmmmmm',
      ])}
      ${g('av-prop fb', 9, [
        '......................wa',
        '.....................aww',
        '...................wwa..',
        '..................aaw...',
        '..................w.....',
        '..................kkkkkk',
        '..................waawwa',
        '..................mmmmmm',
        '..................mwwwwm',
        '..................mmmmmm',
        '..................mwwmmm',
        '..................mmmmmm',
      ])}`),

    // Eigene Agenten: knuffiger Roboter mit einem großen Auge und Antenne in der gewählten Farbe.
    custom: (id) => wrap(`custom av-${id}`, 'var(--agent-color, #8a8780)', `
      ${g('av-hat', 2, ['...........ll...........', '...........ll...........', '...........mm...........', '...........mm...........', '...........mm...........', '...........mm...........'])}
      ${face({
        idle: `<g class="av-idle">${g('av-eyes', 11, ['..........wwww..........', '..........wkkw..........', '..........wkkw..........', '..........wwww..........'])}${g('', 16, ['...........kk...........'])}</g>`,
        work: `<g class="av-work">${g('', 12, ['..........kkkk..........', '.........k....k.........'])}${g('', 15, ['..........kkkk..........', '..........krrk..........', '...........kk...........'])}</g>`,
        wait: `<g class="av-wait">${g('', 10, ['.........wwwwww.........', '.........wwwwww.........', '.........wwkkww.........', '.........wwkkww.........', '.........wwwwww.........'])}${g('', 16, ['...........kk...........', '...........kk...........'])}</g>`,
      })}`, { wave: true }),

    // Kurz auftauchende Helfer: Pixel-Gespenst.
    dynamic: () => wrap('dynamic', '#8a8780', face(), {
      arms: false,
      body: g('av-body', 7, [
        '.........bbbbbb.........',
        '.......bbbbbbbbbb.......',
        '......bbbbbbbbbbbb......',
        '.....bllbbbbbbbbbbb.....',
        '.....blbbbbbbbbbbbb.....',
        '.....bbbbbbbbbbbbbb.....',
        '.....bbbbbbbbbbbbbb.....',
        '.....bbbbbbbbbbbbbb.....',
        '.....bbbbbbbbbbbbbb.....',
        '.....bbbbbbbbbbbbbb.....',
        '.....bbbbbbbbbbbbbb.....',
        '.....bbbbbbbbbbbbbb.....',
        '.....bb.bbb..bbb.bb.....',
        '.....b...b....b...b.....',
      ]),
    }),
  };

  // Neben der Pixel-Figur ein Bild für die 3D-Figur (figures.js wählt die Datei je Zustand).
  // Eigene Agenten: Figur in ihrer Farbe. Die Klasse .fig3d blendet um (Schalter in „Agenten verwalten“).
  const fig3d = (name) => `<img class="av av3d" data-fig="${name}" alt="" aria-hidden="true" draggable="false">`;
  window.avatarFor = (id, agent) => {
    if (id.startsWith('dyn:')) return FIGURES.dynamic() + fig3d('dynamic');
    if (agent?.custom || !Object.hasOwn(FIGURES, id)) return FIGURES.custom(id) + fig3d(agent?.color ? `custom-${agent.color}` : 'custom');
    return FIGURES[id]() + fig3d(id);
  };

  // Figur an der Tür für „Schnittstelle für Kollegen“: Die Leitung ist der Türsteher. Drei Bilder, die sich in der Form
  // unterscheiden, nicht nur in der Farbe: zu (Tür zu, Figur schläft), probe (Spalt offen, Figur wach),
  // offen (Tür weit auf, Figur winkt). „steht“ = gestört: Tür zu, Figur mit Ausrufezeichen.
  // d/D = Türblatt hell/dunkel, y = Licht und Klinke, m = Rahmen. Bewegung und Farben: styles.css (.tuer).
  const TUER = {
    zu: ['....mmmmmmmmmmmmmm', '....mddddddddddddm', ...Array(6).fill('....mdDDDDddDDDDdm'), '....mddddddddddddm', '....mddddddddddddm', '....mddddddddddydm', '....mddddddddddydm',
      ...Array(6).fill('....mdDDDDddDDDDdm'), '....mddddddddddddm', '....mddddddddddddm'],
    offen: ['....mmmmmmmmmmmmmm', 'd...myyyyyyyyyyyym', 'ddd.myyyyyyyyyyyym', ...Array(7).fill('dDDdmyyyyyyyyyyyym'), 'dddymyyyyyyyyyyyym', ...Array(7).fill('dDDdmyyyyyyyyyyyym'), 'dddd.yyyyyyyyyyyy.', 'dd..yyyyyyyyyyyyyy'],
  };
  const SCHLAF = `<g class="av-idle">${g('', 13, ['.......kkk....kkk.......'])}${SMILE}</g>`;
  window.tuerFor = (zustand) => {
    let figur = FIGURES.claude();
    if (zustand === 'zu') figur = figur.replace(FACE.idle, SCHLAF).replace('</svg>', `${g('tuer-z', 0, ['.................kkkkk..', '....................k...', '...................k....', '..................k.....', '.................kkkkk..'])}</svg>`);
    const stand = zustand === 'offen' ? ' px-work' : zustand === 'steht' ? ' px-wait' : '';
    return `<div class="tuer tuer-${zustand}${stand}" aria-hidden="true">${figur}<svg class="av tuer-bild" viewBox="0 0 18 24" shape-rendering="crispEdges">${g('', 2, TUER[zustand] || TUER.zu)}</svg></div>`;
  };
})();
