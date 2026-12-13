import MarkdownIt from 'markdown-it';

const input = [
  '# Ink & Paper', '',
  '- **Pen** <blue>',
  '- [Journal](/shop "Paper")', '',
  '> Try `x < y` before *checkout*.',
].join('\n');
console.log(new MarkdownIt().render(input));
