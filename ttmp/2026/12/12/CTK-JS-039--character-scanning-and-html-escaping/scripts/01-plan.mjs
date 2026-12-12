import assert from 'node:assert/strict';
import { htmlScanPlan } from '../../../../../../apps/js/src/ssr-scan.ts';
const html = /["'&<>]/.source;
assert.equal(htmlScanPlan(html, ''), true);
for (const flags of ['g','i','y']) assert.equal(htmlScanPlan(html, flags), false);
for (const other of ['[xy]', '[^<>]', '[a-z]', '["\'&><]', '[<<<<<]'])
  assert.equal(htmlScanPlan(other, ''), false);
console.log('only the supported spelling and flags were selected');
