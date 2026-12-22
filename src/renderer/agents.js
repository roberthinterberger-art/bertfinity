// Die eingebauten Agenten (Aussehen und Teams). Welche davon sichtbar sind und welche
// eigenen dazukommen, liefert der Hauptprozess – siehe applyAgentState unten. `match` ordnet Subagent-Typen aus Claude Code
// (z. B. "claude-seo:seo-technical") dem passenden Schild zu, damit ganze Teams
// gebündelt unter einem Lämpchen erscheinen statt die Leiste zu fluten.
// `team` sind feste Mitglieder, die im aufgeklappten Schild immer angezeigt werden.
window.BF_BUILTIN = [
  {
    id: 'design', label: 'Design',
    match: [/^bertfinity:design/],
    team: [
      { type: 'bertfinity:design', label: 'Design-Lead' },
      { type: 'bertfinity:design-typografie', label: 'Typografie' },
      { type: 'bertfinity:design-farbe', label: 'Farbe' },
      { type: 'bertfinity:design-layout', label: 'Layout' },
      { type: 'bertfinity:design-logo', label: 'Logo' },
      { type: 'bertfinity:design-bild', label: 'Bild/Foto' },
      { type: 'bertfinity:design-3d', label: '3D' },
    ],
  },
  { id: 'code', label: 'Code', match: [/^bertfinity:code$/] },
  {
    id: 'seo', label: 'SEO/GEO',
    match: [/^bertfinity:seo$/, /^claude-seo:/],
    // Die Spezialisten stammen aus dem separat installierten Plugin "claude-seo".
    team: [
      { type: 'bertfinity:seo', label: 'SEO-Lead' },
      { type: 'claude-seo:seo-technical', label: 'Technik' },
      { type: 'claude-seo:seo-content', label: 'Inhalt' },
      { type: 'claude-seo:seo-schema', label: 'Strukturierte Daten' },
      { type: 'claude-seo:seo-sitemap', label: 'Sitemap' },
      { type: 'claude-seo:seo-performance', label: 'Performance' },
      { type: 'claude-seo:seo-visual', label: 'Darstellung' },
      { type: 'claude-seo:seo-image-gen', label: 'Bilder' },
      { type: 'claude-seo:seo-geo', label: 'KI-Suche (GEO)' },
      { type: 'claude-seo:seo-agentic', label: 'Agenten-Tauglichkeit' },
      { type: 'claude-seo:seo-sxo', label: 'Suchintention (SXO)' },
      { type: 'claude-seo:seo-cluster', label: 'Themen-Cluster' },
      { type: 'claude-seo:seo-backlinks', label: 'Backlinks' },
      { type: 'claude-seo:seo-local', label: 'Lokal' },
      { type: 'claude-seo:seo-maps', label: 'Karten' },
      { type: 'claude-seo:seo-ecommerce', label: 'E-Commerce' },
      { type: 'claude-seo:seo-drift', label: 'Änderungs-Wächter' },
      { type: 'claude-seo:seo-flow', label: 'FLOW' },
      { type: 'claude-seo:seo-google', label: 'Google-Daten' },
      { type: 'claude-seo:seo-dataforseo', label: 'DataForSEO' },
      { type: 'claude-seo:seo-posthog', label: 'PostHog' },
    ],
  },
  { id: 'redaktion', label: 'Redaktion', match: [/^bertfinity:redaktion$/] },
  { id: 'research', label: 'Research', match: [/^bertfinity:research$/, /^Explore$/] },
  { id: 'qa', label: 'QA', match: [/^bertfinity:qa$/] },
  { id: 'video', label: 'Video', match: [/^bertfinity:video$/] },
];

window.BF_AGENTS = window.BF_BUILTIN;

// Aus dem Zustand des Hauptprozesses die Schild-Liste bauen: eingebaute ohne die
// ausgeblendeten (SEO-Spezialisten nur, wenn claude-seo installiert ist), dann die eigenen.
window.applyAgentState = (st) => {
  const hidden = new Set(st.builtin.filter((a) => a.hidden).map((a) => a.id));
  const builtin = window.BF_BUILTIN.filter((a) => !hidden.has(a.id)).map((a) => ({
    ...a,
    team: a.team?.filter((m) => st.seoInstalled || !m.type.startsWith('claude-seo:')),
    match: a.match.filter((re) => st.seoInstalled || re.source !== '^claude-seo:'),
  }));
  const custom = st.custom.map((a) => ({
    id: a.id, label: a.label, custom: true, color: a.color,
    match: [new RegExp(`^mein-team:${a.id}$`)],
  }));
  window.BF_AGENTS = [...builtin, ...custom];
};

// Lesbare Namen für Agenten, die dynamisch auftauchen.
window.BF_LABELS = {
  'bertfinity:rat-skeptiker': 'Skeptiker',
  'bertfinity:rat-pragmatiker': 'Pragmatiker',
  'bertfinity:rat-kritiker': 'Kritiker',
  'general-purpose': 'Helfer',
  Plan: 'Planer',
  'claude-code-guide': 'Claude-Guide',
};
