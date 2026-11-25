// Die festen Standard-Agenten. `match` ordnet Subagent-Typen aus Claude Code
// (z. B. "claude-seo:seo-technical") dem passenden Chip zu, damit Plugin-Teams
// gebündelt unter einem Lämpchen erscheinen statt die Leiste zu fluten.
window.BF_AGENTS = [
  {
    id: 'design', label: 'Design',
    team: ['Typografie', 'Farbe', 'Layout', 'Logo'],
    match: [/^(bertfinity:)?design/, /typo|farbe|color|layout|logo/i],
  },
  { id: 'code', label: 'Code', match: [/^(bertfinity:)?code$/] },
  { id: 'seo', label: 'SEO', match: [/^(bertfinity:)?seo$/, /^claude-seo:/] },
  { id: 'redaktion', label: 'Redaktion', match: [/^(bertfinity:)?redaktion/] },
  { id: 'research', label: 'Research', match: [/^(bertfinity:)?research$/, /^Explore$/] },
  { id: 'qa', label: 'QA', match: [/^(bertfinity:)?qa$/] },
];
