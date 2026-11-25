// Die festen Standard-Agenten. `match` ordnet Subagent-Typen aus Claude Code
// (z. B. "claude-seo:seo-technical") dem passenden Schild zu, damit ganze Teams
// gebündelt unter einem Lämpchen erscheinen statt die Leiste zu fluten.
// `team` sind feste Mitglieder, die im aufgeklappten Schild immer angezeigt werden.
window.BF_AGENTS = [
  {
    id: 'design', label: 'Design',
    match: [/^bertfinity:design/],
    team: [
      { type: 'bertfinity:design', label: 'Design-Lead' },
      { type: 'bertfinity:design-typografie', label: 'Typografie' },
      { type: 'bertfinity:design-farbe', label: 'Farbe' },
      { type: 'bertfinity:design-layout', label: 'Layout' },
      { type: 'bertfinity:design-logo', label: 'Logo' },
    ],
  },
  { id: 'code', label: 'Code', match: [/^bertfinity:code$/] },
  { id: 'seo', label: 'SEO', match: [/^bertfinity:seo$/, /^claude-seo:/], team: [{ type: 'bertfinity:seo', label: 'SEO-Lead' }] },
  { id: 'redaktion', label: 'Redaktion', match: [/^bertfinity:redaktion$/] },
  { id: 'research', label: 'Research', match: [/^bertfinity:research$/, /^Explore$/, /^web-fetch$/] },
  { id: 'qa', label: 'QA', match: [/^bertfinity:qa$/] },
];

// Lesbare Namen für Agenten, die dynamisch auftauchen.
window.BF_LABELS = {
  'bertfinity:rat-skeptiker': 'Skeptiker',
  'bertfinity:rat-pragmatiker': 'Pragmatiker',
  'bertfinity:rat-kritiker': 'Kritiker',
  'general-purpose': 'Helfer',
  Plan: 'Planer',
  'claude-code-guide': 'Claude-Guide',
};
