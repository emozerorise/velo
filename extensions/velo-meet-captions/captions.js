const labelPattern = /^(?:(?:live |closed )?captions?|subtitles?|คำบรรยาย(?:สด)?|sous-titres?|subtítulos?|legendas?|untertitel|字幕|자막)$/i;
const textOf = element => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const visible = element => !element.hidden && element.getClientRects().length > 0;

export function captionRegions(root) {
  return [...root.querySelectorAll('[role="region"][aria-label], .a4cQT')]
    .filter(element => visible(element) && (element.classList.contains('a4cQT') ||
      labelPattern.test(element.getAttribute('aria-label') ?? '')));
}

export function readCaptionRows(regions, { namedOnly = false } = {}) {
  const rows = new Map();
  function visit(element, depth) {
    if (depth > 7 || !visible(element)) return;
    const knownName = element.querySelector('.NWpY1d');
    const knownSpeech = element.querySelector('.iTTPOb') ?? element.querySelector('.ygicle');
    const children = [...element.children].filter(visible).filter(child => textOf(child));
    const plainRow = children.length === 2 && children[0].children.length <= 1 &&
      // Keep nested lists out of this heuristic.
      [...children[1].children].filter(child => child.children.length > 1).length === 0;
    const speaker = textOf(knownName ?? (plainRow ? children[0] : null));
    const text = textOf(knownSpeech ?? (plainRow ? children[1] : null));
    if ((!namedOnly || (knownName && knownSpeech)) &&
        speaker && text && speaker.length <= 80 && text.length <= 2000 &&
        !/[.!?。！？]$/.test(speaker) && !labelPattern.test(speaker)) {
      const row = knownName?.closest('.nMcdL') ?? element;
      rows.set(row, { element: row, speaker, text });
      return;
    }
    for (const child of element.children) visit(child, depth + 1);
  }
  for (const region of regions) {
    const namedRows = [...region.querySelectorAll('.nMcdL')];
    for (const element of namedRows.length || namedOnly ? namedRows : region.children) visit(element, 0);
  }
  return [...rows.values()];
}

export function makeCaptionTracker() {
  const seen = new WeakMap();
  return {
    observe(rows) {
      const updates = [];
      for (const { element, speaker, text } of rows) {
        const prior = seen.get(element);
        if (prior?.speaker === speaker && prior.text === text) continue;
        // Meet may recycle a caption row for the next utterance.
        const prefix = prior?.text.slice(0, 14) ?? '';
        const sameUtterance = prior?.speaker === speaker &&
          (text.startsWith(prefix) || prior.text.startsWith(text.slice(0, 14)));
        const id = sameUtterance ? prior.id : crypto.randomUUID();
        const item = { id, speaker, text };
        seen.set(element, item);
        updates.push(item);
      }
      return updates;
    },
  };
}
