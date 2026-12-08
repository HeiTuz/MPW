#!/usr/bin/env node
// Static routing/content-size regression only. These are byte budgets, not
// model token limits, actual host usage, output limits, or quality evaluation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BUNDLES, readTargets } from './read_refs.mjs';

const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const kernel = read('SKILL.md');
const kernelBytes = Buffer.byteLength(kernel);
assert.ok(kernelBytes <= 9500, `dispatch kernel grew to ${kernelBytes} bytes; review loading cost`);
assert.match(kernel, /코딩·업무·시스템·자동화·리서치·문서 작성 프롬프트에는 발동하지 않는다/);
assert.match(kernel, /실제 이미지·영상 생성만 요청한 경우에는 해당 실행 스킬/);
assert.match(kernel, /이미 읽은 절.*다시 읽고/);
assert.match(kernel, /링크만으로 전부를 펼치지 않는다/);

for (const removed of ['delegation', 'team', 'research', 'extraction', 'batch', 'text-model-adapt']) {
  assert.equal(Object.hasOwn(BUNDLES, removed), false, `removed non-visual bundle still present: ${removed}`);
}

const route = name => {
  const result = readTargets(BUNDLES[name]);
  assert.equal(result.error, undefined, name);
  return result.text;
};

// Starting context only; task inputs, tool wrappers, extra dependencies,
// reasoning and output are deliberately excluded. Exceeding a budget fails for
// review rather than trimming required guidance or claiming a runtime cap.
const ceilings = {
  'gpt-image-new': 16000,
  'gpt-image-portrait': 18000,
  'gpt-image-edit': 21400,
  video: 22000,
  'video-i2v': 22800,
  'image-other-engine': 20000,
  'seedream-new': 18000,
  'seedream-portrait': 24000,
  'seedream-edit': 14000,
  'seedream-extract': 22800,
  'nano-banana-portrait': 22000,
  map: 4000,
};
const measurements = { kernel: { bytes: kernelBytes, codepoints: [...kernel].length } };
for (const [name, ceiling] of Object.entries(ceilings)) {
  const text = route(name);
  const bytes = Buffer.byteLength(text);
  assert.ok(bytes <= ceiling, `${name}: ${bytes} bytes exceeds ${ceiling}; review route scope`);
  measurements[name] = { reference_bytes: bytes, reference_codepoints: [...text].length, kernel_plus_reference_bytes: kernelBytes + bytes };
}
console.log('Static context routing passes; UTF-8 bytes/codepoints only, actual model token usage NOT MEASURED.');
console.log(JSON.stringify(measurements, null, 2));
