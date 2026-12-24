// checks/_text.js: helpers for the chapter checks. says(chapter, …) asserts that the text contains each phrase, so a check
// that recomputes a number and then calls says() fails when either the number or the sentence changes.
const assert = require('assert'), fs = require('fs'), path = require('path');
const text = (slug) => fs.readFileSync(path.join(__dirname, '..', 'chapters', slug + '.md'), 'utf8').replace(/```svg[\s\S]*?```/g, '');
const says = (slug) => { const t = text(slug); return (...phrases) => { for (const p of phrases) assert(t.includes(p), `${slug} does not say "${p}"`); }; };
const near = (x, y, rel, what) => assert(Math.abs(x - y) <= rel * Math.abs(y), `${what}: ${x} is not within ${rel} of ${y}`);
module.exports = { assert, text, says, near };
