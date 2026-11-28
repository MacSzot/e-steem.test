export function parseDay(day, raw) {
  const steps = [];
  if (day >= 3) steps.push({ type: 'microphone' });
  let number = 0;
  for (const row of raw.split(/\r?\n/)) {
    if (day === 1 && !row.trim()) continue;
    const line = day === 1 ? row.trim() : row.match(/^\d+\. (.+)$/)?.[1];
    if (line) {
      number++;
      const speak = line.startsWith('**') && line.endsWith('**');
      steps.push({ type: speak ? 'speak' : 'read', text: speak ? line.slice(2, -2) : line, number });
      if (day === 2 && number === 5) steps.push({ type: 'microphone' });
    }
    const word = day >= 4 && row.match(/^Expected word: \*\*(.+)\*\*$/);
    if (word) {
      steps.push({ type: 'word', word: word[1] });
      if (day === 5 && number === 30) steps.push({ type: 'camera' });
    }
  }
  if (!number) throw Error('This session has no lines.');
  return { steps, number };
}

export function matchesWord(expected, transcript) {
  const normalize = text => text.normalize('NFKC').toLowerCase()
    .trim().replace(/^[\p{P}]+|[\p{P}]+$/gu, '').trim();
  return normalize(expected) === normalize(transcript);
}
