#!/usr/bin/env node
// Structure tests for scripts/find_tokens.mjs and the lexicon tables it reads. Prose in the tables is not pinned.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CULTURES, LEXICON_DIR, MINOR_TAG, ROWS_ARE_CANDIDATES, SLUGS, STILL_SLUGS, VIDEO_SLUGS, drawRandom, findLookCandidates, findLookCards, loadAll, loadLayer, runCli, search } from './find_tokens.mjs';
import { main as runReadLook } from './read_look.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(scripts, 'find_tokens.mjs');
const runSubprocess = (args, file = cli, opts = {}) => {
  const res = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', ...opts });
  return { status: res.status ?? 1, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
};
const tokensOf = (terms, opts = {}, limit = 6) =>
  search({ terms, ...opts }).flatMap((l) => l.matches.slice(0, limit).map((m) => m.token));

const nonsense = 'zzqxjv';

// Every table parses, rows have all columns, tokens are unique inside a layer, and the file list matches SLUGS.
assert.deepEqual(fs.readdirSync(LEXICON_DIR).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort(), [...SLUGS].sort());
for (const { slug, rows } of loadAll()) {
  assert.ok(rows.length > 0, slug);
  const seen = new Set();
  for (const r of rows) {
    assert.ok(r.token && r.looks && r.kind && r.culture.length && r.culture.every((c) => CULTURES.includes(c)), `${slug}: ${r.token}`);
    assert.ok(!seen.has(r.token.toLowerCase()), `${slug}: duplicate ${r.token}`);
    seen.add(r.token.toLowerCase());
  }
}

// Hangul transliterations and other aliases find the original-language token.
const aliasCases = [
  ['신중식', '新中式'], ['코모레비', '木漏れ日'], ['자판기', '自販機'], ['왕가위', '王家卫'],
  ['프리쿠라', 'プリクラ'], ['유카타', '浴衣'], ['한복', '한복'], ['냉백피', '쿨톤 새틴 베이스'], ['투명감', '透明感'], ['시오케이', '塩系'], ['고다르', 'Jean-Luc Godard'], ['치파오', '旗袍'],
];
for (const [query, token] of aliasCases) assert.ok(tokensOf([query]).includes(token), `${query} -> ${token}`);

// The first candidate for a placement, coverage or finish must not impose a hue or a whole look.
for (const [query, token] of [
  ['헤일로 아이', 'Halo Eye'], ['버건디 헤일로 아이', 'Burgundy Halo Eye'],
  ['가로 볼터치', '横長チーク'], ['드레이핑 치크', '블러셔 드레이핑'],
  ['숙취 메이크업', 'イガリ風おフェロメイク'], ['숙취 홍조', '취한 듯한 블러셔'],
  ['크림 블러셔', '크림 블러셔'], ['글로우 블러셔', '듀이 블러셔'],
  ['무광 립', '매트 립'], ['립 경계 흐리게', '블러 립'],
  ['낮은 커버력', 'Sheer Coverage'], ['중간 커버력', 'Medium Coverage'],
  ['베이스 매트하게', 'Soft Matte Finish'], ['눈썹 앞머리 빈 곳', '눈썹앞머리 결채우기'],
  ['강아지상 아이라인', '퍼피 아이라인'], ['아래에서 올리는 캣아이', 'Reverse Cat Eye'],
  ['귀 앞쪽에 블러셔', '外側チーク'], ['볼터치 세로로', '縦長チーク'],
  ['윗입술 아랫입술 다른 색', 'Two-Tone Lips'], ['입술 가운데 밝게', 'Reverse Ombre Lips'],
  ['이마랑 코만 보송하게', 'T존 파우더링'], ['잡티만 점으로 가리기', '핀포인트 컨실링'],
  ['눈썹 끝만 길게', '눈썹꼬리 연장'], ['눈썹꼬리 가늘게', 'Tapered Brow Tail'],
  ['끝만 가늘게', 'Tapered Brow Tail'], ['바깥볼 볼터치', '外側チーク'],
  ['이마 가운데 코 번들거림', 'T존 파우더링'], ['눈 볼 입술 한 계열', '모노크롬 메이크업'],
  ['자두색', 'Deep Plum Lip'], ['앞볼 삼각존 하이라이터', '面中提亮'],
  ['씨존 하이라이터', 'Cゾーンハイライト'], ['눈동자 아래 글리터', '涙袋中央ラメ'],
  ['눈동자 위만 두꺼운 아이라인', '黒目上ライン'], ['눈동자 위아래 마스카라', '黒目上下まつげ'],
  ['컬러 브로우 마스카라', '眉マスカラ'], ['입꼬리 쪽만 더 짙게', 'Corner-Shaded Lips'],
  ['모공 프라이머', 'Pore-Blur Primer'], ['눈꼬리 절반 속눈썹', '눈꼬리 하프래시'],
]) {
  assert.deepEqual(tokensOf([query], { layers: ['hair-makeup'] }, 1), [token], query);
}
for (const [terms, token] of [
  [['눈썹꼬리', '길게'], '눈썹꼬리 연장'],
  [['눈썹꼬리', '가늘게'], 'Tapered Brow Tail'],
  [['눈꼬리', '속눈썹'], '눈꼬리 하프래시'],
  [['귀 앞', '바깥볼', '볼터치'], '外側チーク'],
  [['윗입술 산', '홈'], '립산 메우기'],
  [['이마', '코', '번들거림'], 'T존 파우더링'],
  [['한 계열', '메이크업'], '모노크롬 메이크업'],
]) {
  assert.deepEqual(tokensOf(terms, { layers: ['hair-makeup'] }, 1), [token], terms.join(','));
}

// Spacing, hyphen and middle-dot variants match: the spaced query finds the unspaced token, and an unspaced query finds the hyphenated alias.
for (const [query, token] of [['시스루 뱅', '시스루뱅'], ['시스루뱅', 'see-through bangs'], ['seethroughbangs', 'see-through bangs']]) {
  const found = search({ terms: [query] }).flatMap((l) => l.matches.flatMap((m) => [m.token, ...m.aliases]));
  assert.ok(found.includes(token), `${query} -> ${token}`);
}
// The squashed form never crosses word boundaries: "한복" must not hit an alias like "젖은 듯한 복고 컬" (it still finds the 한복 token).
for (const layer of search({ terms: ['한복'] })) {
  for (const m of layer.matches) {
    const direct = [m.token, ...m.aliases].some((x) => x.toLowerCase().includes('한복')) || m.tags.some((t) => t.includes('한복')) || m.looks.toLowerCase().includes('한복') || m.culture.includes('한복');
    assert.ok(direct, `${m.token} matched 한복 only across a word boundary`);
  }
}
// Width and case do not matter.
assert.ok(tokensOf(['ＣＣＤ 카메라']).includes('CCD 카메라') && tokensOf(['kodak portra 400']).includes('Kodak Portra 400'));

// A spaced phrase that matches nothing as written is retried word by word; one-character words are skipped.
assert.ok(tokensOf(['90년대 홍콩 영화']).includes('港风妆'), 'spaced phrase falls back to its words');
{
  // The split is decided per layer: layers where the phrase matches as written keep it, the others use its words.
  const hk = Object.fromEntries(search({ terms: ['90년대 홍콩'] }).map((l) => [l.slug, l.matches.map((m) => m.token)]));
  assert.ok(hk.outfit.includes('港风西装') && hk.pose.includes('倚门而立'), 'phrase reaches layers where only its words match');
  // A one-character Hangul word keeps its meaning but matches exactly only: rain rows appear, 첫눈 does not lead.
  const rain = search({ terms: ['비 오는 골목'], layers: ['scene'] })[0].matches.map((m) => m.token);
  assert.ok(rain.includes('비 오는 창가') && rain[0] !== '첫눈', 'one-character word 비 still finds rain rows');
}
assert.ok(search({ terms: [nonsense + ' ' + nonsense] }).every((l) => !l.matches.length));

// Layer and culture filters.
const sceneOnly = search({ terms: ['카페'], layers: ['scene'] });
assert.deepEqual(sceneOnly.map((l) => l.slug), ['scene']);
for (const layer of search({ terms: ['카페'], culture: 'KR' })) {
  for (const m of layer.matches) assert.ok(m.culture.includes('KR'), `${m.token} is not KR`);
}
assert.ok(search({ terms: ['카페'], culture: 'KR' }).some((l) => l.matches.length));

// Ranking: an exact token match outranks a substring match.
const komo = search({ terms: ['木漏れ日'], layers: ['light'] })[0].matches;
assert.equal(komo[0].token, '木漏れ日');

// --random: an injected picker makes the draw deterministic (index 0 each time: first match, then the last one).
const results = search({ terms: ['고요'], layers: ['scene', 'expression'], culture: 'KR' });
const drawn = drawRandom(results, 2, () => 0);
for (let i = 0; i < results.length; i++) {
  const m = results[i].matches;
  assert.ok(m.length >= 2);
  assert.deepEqual(drawn[i].matches.map((x) => x.token), [m[0].token, m.at(-1).token]);
}
assert.deepEqual(drawRandom(search({ terms: [nonsense], layers: ['scene'] }), 2, () => 0)[0].matches, []);

// --random never draws a row tagged 아동·학생, while a direct search still returns it.
const minorRows = loadAll().flatMap((l) => l.rows.filter((r) => r.tags.includes(MINOR_TAG)).map((r) => ({ slug: l.slug, token: r.token })));
assert.ok(minorRows.length > 0);
const sample = minorRows[0];
const pool = search({ terms: [sample.token], layers: [sample.slug] });
assert.ok(pool[0].matches.some((m) => m.token === sample.token), 'direct search finds the tagged row');
for (const layer of drawRandom(search({ terms: minorRows.map((r) => r.token), layers: [sample.slug] }), 1000, () => 0)) {
  assert.ok(layer.matches.every((m) => !m.tags.includes(MINOR_TAG)), 'a tagged row was drawn at random');
}

// Recall fixture: Korean requests, their query terms, and tokens that must come back.
const fx = JSON.parse(fs.readFileSync(path.join(scripts, 'fixtures', 'lexicon_recall.json'), 'utf8'));
assert.ok(fx.cases.length >= 20);
for (const c of fx.cases) for (const t of c.expect) assert.ok(!c.q.includes(t), `identity expectation: ${c.request} -> ${t}`);
const lexiconTokens = new Set(loadAll().flatMap((l) => l.rows.map((r) => r.token)));
const misses = [];
let sum = 0;
for (const c of fx.cases) {
  assert.ok(c.q.length && c.expect.length >= 3 && c.expect.length <= 6, c.request);
  for (const t of c.expect) assert.ok(lexiconTokens.has(t), `fixture token not in lexicon: ${t}`);
  const got = new Set(tokensOf(c.q, {}, fx.limit));
  const missed = c.expect.filter((t) => !got.has(t));
  if (missed.length) misses.push(`${c.request}: ${missed.join(', ')}`);
  sum += (c.expect.length - missed.length) / c.expect.length;
}
const mean = sum / fx.cases.length;
assert.ok(mean >= fx.min_mean_recall, `mean recall ${mean.toFixed(3)} < ${fx.min_mean_recall}\n${misses.join('\n')}`);
console.log(`find_tokens: ${fx.cases.length} cases, mean recall ${mean.toFixed(3)}${misses.length ? `; missed: ${misses.join(' / ')}` : ''}`);

// Camera is a layer of its own: `--layers camera` finds composition rows, and the moved telephoto row lives there.
assert.ok(SLUGS.includes('camera'));
assert.ok(tokensOf(['过肩'], { layers: ['camera'] }).includes('过肩镜头'), 'camera layer finds over-the-shoulder');
assert.ok(search({ terms: ['长焦压缩'], layers: ['optics'] })[0].matches.length === 0 && tokensOf(['长焦压缩'], { layers: ['camera'] }).includes('长焦压缩'), 'telephoto compression is a Camera row');

// Phrase queries: brackets and slashes split a phrase, filler words (감성, 느낌, 스타일, 룩, vibe) are dropped, Latin words match whole words only.
{
  const hk = tokensOf(['90년대 홍콩영화(왕가위 감성)']);
  assert.ok(hk.includes('王家卫'), 'bracketed phrase reaches 왕가위 rows');
  const withFiller = search({ terms: ['왕가위 감성'], layers: ['optics'] })[0].matches.map((m) => m.token);
  const without = search({ terms: ['왕가위'], layers: ['optics'] })[0].matches.map((m) => m.token);
  assert.deepEqual(withFiller, without, 'a filler word does not change the rows');
  assert.ok(tokensOf(['Nouvelle Vague']).every((t) => t !== 'Vaguelettes de la Seine'), 'a split Latin word does not match inside another word');
  assert.deepEqual(tokensOf(['홍콩/왕가위'], { layers: ['optics'] }).slice(0, 1), tokensOf(['왕가위'], { layers: ['optics'] }).slice(0, 1), 'a slash splits a phrase');
}

// A tag that is a look card's calling name matches only a term equal to it: the medium word "폴라로이드" does not pull the swimsuit rows the Polaroid cards use,
// while the card's own name still reaches them.
{
  const swim = (t) => /수영복|swimsuit|bikini/i.test(t);
  assert.ok(!tokensOf(['폴라로이드'], { layers: ['outfit'] }, 50).some(swim), 'a medium word does not match look-name tags by prefix');
  assert.ok(tokensOf(['폴라로이드 빛샘'], { layers: ['outfit'] }, 50).some(swim), 'the card name itself reaches the rows the card uses');
}
// When the query called a card, the words of its name score on exact matches only and era words are dropped from the layer search,
// so "Kodak Gold 200" does not hit a "gold thread" legwear row and "90년대 홍콩영화(왕가위 감성)" does not pull every 90s-tagged row.
{
  const gold = ['Kodak Gold 200'];
  assert.ok(search({ terms: gold, layers: ['legwear'] })[0].matches.length > 0, 'without a card the split word "gold" still matches');
  assert.equal(search({ terms: gold, layers: ['legwear'], cards: findLookCards(gold) })[0].matches.length, 0, 'with the card called it does not');
  const hk = ['90년대 홍콩영화(왕가위 감성)'];
  const optics = (cards) => search({ terms: hk, layers: ['optics'], cards })[0].matches.map((m) => m.token);
  assert.ok(optics([]).includes('Kodak FunSaver'), 'without a card the era word matches 90s-tagged rows');
  assert.ok(!optics(findLookCards(hk)).includes('Kodak FunSaver') && optics(findLookCards(hk)).includes('王家卫'), 'with the card called the era word is dropped and the look rows stay');
  assert.ok(tokensOf(['90년대 스타일'], { layers: ['legwear'] }, 50).includes('ルーズソックス'), 'a plain era query with no card still finds era rows');
}

// The new part and expression rows are found by what a request calls them.
for (const [query, token] of [['한옥 마당', '마당'], ['창호지', '창호지'], ['오비', '帯'], ['개완', '盖碗'], ['멈칫', '멈칫'], ['쿄톤', 'きょとん'], ['북커버', 'ブックカバー']]) {
  assert.ok(search({ terms: [query] }).flatMap((l) => l.matches.map((m) => m.token)).includes(token), `${query} -> ${token}`);
}

// Fashion & eyewear brand rows resolve cleanly via KR/CN/JP/EN aliases without cross-layer duplicates.
for (const [query, token, layer] of [
  ['디올', 'Dior', 'style'],
  ['셀린느', 'Celine', 'style'],
  ['생로랑', 'Saint Laurent', 'style'],
  ['보테가 베네타', 'Bottega Veneta', 'style'],
  ['로에베', 'Loewe', 'style'],
  ['구찌', 'Gucci', 'style'],
  ['더로우', 'The Row', 'style'],
  ['마르지엘라', 'Maison Margiela', 'style'],
  ['아크네 스튜디오', 'Acne Studios', 'style'],
  ['렉토', 'Recto', 'style'],
  ['우영미', 'Wooyoungmi', 'style'],
  ['꼼데가르송', 'コムデギャルソン', 'outfit'],
  ['요지 야마모토', 'ヨウジヤマモト', 'outfit'],
  ['젠틀몬스터', 'Gentle Monster', 'props-nails'],
]) {
  assert.ok(tokensOf([query], { layers: [layer] }).includes(token), `${query} -> ${token} (${layer})`);
}

const partRows = loadAll().flatMap((l) => l.rows.filter((r) => r.tags.includes('부분')).map((r) => ({ ...r, layer: l.slug })));
const runLocal = (args) => {
  let stdout = '';
  let stderr = '';
  const status = runCli(args, {
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
  });
  assert.equal(typeof status, 'number');
  return { status, stdout, stderr };
};
const runLocalJson = (args) => JSON.parse(runLocal(args).stdout);
const firstCandidates = (q) => runLocalJson(['--q', q, '--json']).candidates;
const candidateSlugs = (q) => firstCandidates(q).map((c) => c.slug);

{
  // Look cards: the CLI prints a "## Look card" block first when the query names a look, and says so in JSON.
  for (const q of ['90년대 홍콩영화(왕가위 감성)', '왕가위', '港风', '홍콩 영화']) {
    const out = runLocal(['--q', q, '--limit', '2']);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /^## Look card\n.+ — references\/image\/looks\/wong-kar-wai\.md\nnew image: node scripts\/read_look\.mjs wong-kar-wai --outline, then --branch <A\|B\|C\|D> \[--set S<n>\] \[--pair <n>\]\nextract: node scripts\/read_look\.mjs wong-kar-wai --facts, then --branch <A\|B\|C\|D> --no-pairs\n/, q);
    const json = runLocalJson(['--q', q, '--json']);
    assert.deepEqual(json.looks.map((l) => l.slug), ['wong-kar-wai'], q);
  }
  for (const q of ['홍콩', '신중식,찻집', '老钱风', '홍콩 여행 스냅']) {
    const out = runLocal(['--q', q]);
    assert.ok(!/^## Look card$/m.test(out.stdout), `${q} calls no card`);
    const json = runLocalJson(['--q', q, '--json']);
    assert.deepEqual(json.looks, []);
  }

  // The card block and the candidate block name the command that reads image-brief's '룩 카드' subsection; a query that names no card and has no candidates prints neither.
  const pointer = 'node scripts/read_refs.mjs "references/image/image-brief.md#룩 카드"';
  assert.ok(runLocal(['--q', '왕가위', '--limit', '2']).stdout.includes(pointer), 'the Look card block carries the read pointer');
  {
    const out = runLocal(['--q', '필카 감성', '--limit', '2']);
    assert.ok(out.stdout.includes('## Look card candidates') && out.stdout.includes(pointer), 'the candidate block carries the read pointer');
  }
  assert.ok(!runLocal(['--q', '老钱风']).stdout.includes(pointer), 'an ordinary query prints no pointer');

  // The card is found however the query was cut: commas and brackets are ignored, and a name's words match in any order.
  for (const q of ['캘리포니아, 골든아워, 해변, Kodak Gold 200', '골든아워 캘리포니아 해변,Gold Kodak 200', '캘리포니아(골든아워), Kodak Gold 200']) {
    const json = runLocalJson(['--q', q, '--json']);
    assert.deepEqual(json.looks.map((l) => l.slug).sort(), ['california-golden-hour', 'kodak-gold-200'], q);
  }

  // A query that only touches a card's "do not call" words prints candidates with their summary and read command, never as a called card.
  for (const [q, slug] of [['필카 감성, 한강', 'korea-old-film-light-leak'], ['일회용 카메라', 'korea-old-film-light-leak'], ['폴라로이드', 'venice-beach-polaroid-light-leak'], ['카페 감성', 'seoul-cafe-warm-diffuse']]) {
    const out = runLocal(['--q', q]);
    assert.ok(!/^## Look card$/m.test(out.stdout), `${q}: no called card`);
    assert.match(out.stdout, /^## Look card candidates\n/m, q);
    assert.ok(out.stdout.includes(`- ${slug} · `), `${q}: the candidate line names the slug`);
    assert.ok(out.stdout.includes('node scripts/read_look.mjs <slug> --outline') && out.stdout.includes('--facts'), `${q}: one line tells how to read a candidate`);
    const json = runLocalJson(['--q', q, '--json']);
    assert.deepEqual(json.looks, [], q);
    assert.ok(json.candidates.some((c) => c.slug === slug && c.summary && c.file === `references/image/looks/${slug}.md`), `${q} offers ${slug}`);
  }

  // Candidates come out closest to the request first: a culture cue (한강, 도쿄) puts that culture's card first, and the cap of 6 cuts after sorting.
  assert.equal(firstCandidates('필카 감성, 한강')[0].slug, 'korea-old-film-light-leak');
  {
    const c = firstCandidates('필카 감성, 도쿄');
    assert.ok(['fujifilm-classic-neg', 'japan-provia-astia-film', 'utsurundesu-disposable'].includes(c[0].slug));
    assert.ok(c.slice(0, 3).every((x) => /^(fujifilm|japan|utsurundesu)/.test(x.slug)), 'Japanese cards first');
  }
  assert.ok(firstCandidates('필카 감성').length >= 5);

  // The generic disposable-camera word offers both disposable cards; the QuickSnap name belongs to the Japanese disposable card.
  assert.deepEqual(
    runLocalJson(['--q', '일회용 카메라', '--json']).candidates.map((c) => c.slug).filter((s) => ['utsurundesu-disposable', 'korea-old-film-light-leak'].includes(s)).sort(),
    ['korea-old-film-light-leak', 'utsurundesu-disposable'],
  );
  for (const q of ['후지 퀵스냅', 'Fujifilm QuickSnap']) {
    assert.deepEqual(runLocalJson(['--q', q, '--json']).looks.map((l) => l.slug), ['utsurundesu-disposable'], q);
  }
  assert.ok(runLocalJson(['--q', '필카 감성', '--json']).candidates.length >= 5);
  assert.ok(runLocalJson(['--q', '90년대 홍콩영화(왕가위 감성)', '--json']).candidates.every((c) => c.slug !== 'wong-kar-wai'));
  assert.ok(!runLocal(['--q', '老钱风']).stdout.includes('## Look card candidates'));

  // One query can call a 장면 card and a 매체 card together; both come out with their axis so the brief can split the roles.
  for (const q of ['캘리포니아 골든아워, Kodak Gold 200', '캘리포니아 골든아워 코닥 골드 200']) {
    assert.deepEqual(runLocalJson(['--q', q, '--json']).looks.map((l) => [l.slug, l.axis]), [['california-golden-hour', '장면'], ['kodak-gold-200', '매체']], q);
    assert.match(runLocal(['--q', q, '--limit', '1']).stdout, /^## Look card\n.+ \[장면\] — .+\nnew image: .+\nextract: .+\n.+ \[매체\] — .+\nnew image: /, q);
  }

  // A name's words that are scattered over the query call nothing (they stay candidates); a comma or one other word between them is fine.
  {
    const scattered = runLocalJson(['--q', 'a Kodak camera, a gold silk dress, ISO 200', '--json']);
    assert.deepEqual(scattered.looks, [], 'scattered words of Kodak Gold 200 call no card');
    assert.ok(scattered.candidates.some((c) => c.slug === 'kodak-gold-200'), 'the card stays a candidate');
  }
  for (const q of ['Kodak, Gold, 200', 'Kodak Gold ISO 200', 'Kodak 200 gold', 'Kodak Gold 200, no flash']) {
    assert.deepEqual(runLocalJson(['--q', q, '--json']).looks.map((l) => l.slug), ['kodak-gold-200'], q);
  }
  assert.deepEqual(runLocalJson(['--q', '캘리포니아, 골든아워', '--json']).looks.map((l) => l.slug), ['california-golden-hour']);

  // A name with a negation next to it calls nothing and is not offered as a candidate either.
  for (const q of ['no Kodak Gold, clean digital color', 'Kodak Gold 말고 디지털', '코닥 골드 200 말고 포트라', '不要 Kodak Gold 200', 'without Wong Kar-wai, a plain street']) {
    const json = runLocalJson(['--q', q, '--json']);
    assert.deepEqual(json.looks, [], q);
    assert.ok(json.candidates.every((c) => c.slug !== 'kodak-gold-200'), `${q}: the negated card is not offered`);
  }

  // Two cards come out in the order their names appear in the query, not in index order.
  assert.deepEqual(runLocalJson(['--q', 'Kodak Gold 200, 캘리포니아 골든아워', '--json']).looks.map((l) => l.slug), ['kodak-gold-200', 'california-golden-hour']);
  assert.deepEqual(runLocalJson(['--q', '캘리포니아 골든아워, Kodak Gold 200', '--json']).looks.map((l) => l.slug), ['california-golden-hour', 'kodak-gold-200']);
  assert.match(runLocal(['--q', 'Kodak Gold 200, 캘리포니아 골든아워', '--limit', '1']).stdout, /^## Look card\n.+ \[매체\] — .+\nnew image: .+\nextract: .+\n.+ \[장면\] — .+\nnew image: /);

  // Nouvelle Vague has its own card now.
  assert.deepEqual(runLocalJson(['--q', 'Nouvelle Vague', '--json']).looks.map((l) => l.slug), ['nouvelle-vague-16mm']);

  // Photo cues
  for (const [q, slug] of [
    ['비 오는 밤,네온,젖은 도로,투명 우산', 'rainy-night-shinjuku'],
    ['雨夜,ネオン,透明傘', 'rainy-night-shinjuku'],
    ['비 오는 네온 밤거리', 'rainy-night-shinjuku'],
    ['낮,공원,벤치,디카', 'japan-ccd-daylight'],
    ['낮 공원 벤치 디카', 'japan-ccd-daylight'],
    ['카페,창가,오후', 'seoul-cafe-warm-diffuse'],
    ['플래시 터진 실내 스냅', 'y2k-ccd-flash'],
    ['흑백,거리', 'trix-humanist-bw'],
    ['석양,해변', 'california-golden-hour'],
  ]) {
    const cands = candidateSlugs(q);
    assert.ok(cands.slice(0, 3).includes(slug), `${q}: ${slug} is in the first three candidates (${cands.join(', ')})`);
  }
  for (const q of ['고양이, 툇마루, 낮잠', '고양이 툇마루 낮잠 한옥', '인물,여자,스냅,사진', '老钱风']) {
    assert.deepEqual(candidateSlugs(q), [], `${q}: nothing to offer`);
    assert.ok(!runLocal(['--q', q]).stdout.includes('## Look card candidates'), `${q}: no candidate block`);
  }
  assert.ok(candidateSlugs('비 오는 밤,네온,젖은 도로,투명 우산,雨夜,ネオン').length <= 6, 'at most six');
  {
    const cands = firstCandidates('네온,비,우산,신주쿠,밤,젖은 노면');
    const reasons = cands.map((c) => c.matched);
    assert.equal(new Set(reasons).size, reasons.length, `no two candidates for the same cues: ${reasons.join(' / ')}`);
  }
  assert.deepEqual(candidateSlugs('雨夜'), []);
  assert.ok(candidateSlugs('네온사인').includes('rainy-night-shinjuku'));
  assert.ok(!candidateSlugs('no Kodak Gold, clean digital color').includes('kodak-gold-200'));

  // The candidate block repeats the two conditions image-brief's '룩 카드' subsection opens with; when a Look card is explicitly matched, the redundant candidate block is suppressed in text output (while JSON keeps candidates).
  {
    const aloneOut = runLocal(['--q', '필카 감성', '--limit', '2']);
    assert.ok(aloneOut.stdout.includes('no card was named') && aloneOut.stdout.includes('a place name alone'), 'the candidate block alone says no card was named and that a place name names no look');
    const both = runLocal(['--q', '왕가위, 폴라로이드', '--limit', '2']).stdout;
    assert.ok(both.startsWith('## Look card\n') && !both.includes('## Look card candidates'), 'an explicit Look card suppresses the redundant Look card candidates block');
    const bothJson = runLocalJson(['--q', '왕가위, 폴라로이드', '--json']);
    assert.deepEqual(bothJson.looks.map((l) => l.slug), ['wong-kar-wai']);
    assert.ok(bothJson.candidates.length > 0, 'JSON still returns candidates alongside matched looks');
  }

  // Output size ceilings
  for (const [args, limit] of [
    [['--q', '비 오는 밤 신주쿠,투명 우산,여자', '--mode', 'still', '--limit', '3'], 5420],
    [['--q', '툇마루,낮잠,고양이,한옥,오후 햇살,KR', '--mode', 'still', '--limit', '4'], 7210],
    [['--q', '雨夜新宿,透明傘,女性,ネオン', '--mode', 'still', '--limit', '6'], 8560],
    [['--q', '필카 감성', '--mode', 'still', '--limit', '2'], 2450],
    [['--q', '왕가위 느낌, 필카 감성, 비 오는 밤', '--mode', 'still', '--limit', '2'], 4300],
  ]) {
    const out = runLocal(args);
    const sz = Buffer.byteLength(out.stdout);
    assert.ok(sz <= limit, `${args[1]}: ${sz} bytes is over ${limit}`);
  }

  // Part-name rows (tag 부분)
  {
    const out = runLocal(['--q', '한옥,新中式']).stdout;
    const block = out.split('## 문장 속 낱말\n')[1];
    assert.ok(block, 'a 한옥 + 新中式 query prints the part block');
    const lines = block.trim().split('\n').slice(1).filter((line) => !line.startsWith('(+'));
    assert.ok(lines.length >= 2 && lines.length <= 6, `${lines.length} part rows`);
    const found = lines.map((line) => partRows.find((r) => line.startsWith(`${r.token} — ${r.looks}`)));
    assert.ok(found.every(Boolean), 'every printed part row is a 부분 row');
    assert.ok(new Set(found.map((r) => r.layer)).size >= 2, 'part rows come from more than one layer');
    const before = out.split('## 문장 속 낱말')[0];
    for (const line of lines) assert.ok(!before.includes(`${line.split(' — ')[0]} — `), 'a part row is not listed twice');
  }
  {
    const json = runLocalJson(['--q', '한옥,新中式', '--json']);
    assert.ok(json.words.length >= 2 && json.words.every((w) => w.tags.includes('부분')), 'json carries the part rows under words');
    assert.ok(!Object.values(json.layers).flat().some((m) => m.tags.includes('부분')), 'json layers carry no part rows');
  }
  {
    const out = runLocal(['--q', '마당']).stdout;
    assert.ok(out.includes('## 문장 속 낱말\n') && out.includes('마당 — '));
  }
  assert.ok(!runLocal(['--q', '시스루뱅']).stdout.includes('문장 속 낱말'));
  assert.ok(runLocal(['--q', '한옥', '--limit', '12', '--layers', 'scene']).stdout.split('## 문장 속 낱말\n')[1].trim().split('\n').length > 5);
  assert.equal(runLocal(['--q', '한옥', '--random', '2', '--layers', 'scene']).status, 0);
  {
    const named = ['마당', '창살', '문살', '창호지', '기와', '처마', '돌담'];
    const full = runLocal(['--q', `한옥,${named.join(',')}`, '--culture', 'KR']).stdout.split('## 문장 속 낱말\n')[1];
    for (const token of named) assert.ok(full.includes(`\n${token} — `), `${token} is named in the query and prints`);
  }
  {
    const cutRes = runLocal(['--q', '한옥', '--culture', 'KR']);
    const krJson = runLocalJson(['--q', '한옥', '--culture', 'KR', '--json']);
    const cut = cutRes.stdout.split('## 문장 속 낱말\n')[1];
    const more = /\(\+(\d+) more: --limit (\d+)\)/.exec(cut);
    assert.ok(more, 'a cut part block ends with a +N more line');
    const longRes = runLocal(['--q', '한옥', '--culture', 'KR', '--limit', more[2]]);
    const long = longRes.stdout.split('## 문장 속 낱말\n')[1];
    assert.ok(!long.includes('more: --limit') && long.trim().split('\n').length - 1 === 4 + Number(more[1]), 'the suggested --limit shows every part row');
    assert.equal(krJson.words_more, Number(more[1]));
  }
  {
    const multi = runLocalJson(['--q', '한복,고궁', '--json']);
    const outfitTokens = multi.words.filter((w) => w.layer === 'outfit').map((w) => w.token);
    const sceneTokens = multi.words.filter((w) => w.layer === 'scene').map((w) => w.token);
    assert.ok(multi.words.length > 4 && multi.words.length <= 9, `multi-owner query scales past 4 (got ${multi.words.length})`);
    assert.ok(outfitTokens.includes('고름') && outfitTokens.includes('동정'), `한복,고궁 must surface outfit parts 고름/동정 (got ${outfitTokens.join(', ')})`);
    assert.ok(sceneTokens.includes('박석') && sceneTokens.includes('단청'), `한복,고궁 must surface scene parts 박석/단청 (got ${sceneTokens.join(', ')})`);
    const singleHanok = runLocalJson(['--q', '한옥', '--json']);
    const singleHanbok = runLocalJson(['--q', '한복', '--json']);
    assert.ok(singleHanok.words.length <= 4, `single-owner 한옥 stays compact <=4 (got ${singleHanok.words.length})`);
    assert.ok(singleHanbok.words.length <= 4, `single-owner 한복 stays compact <=4 (got ${singleHanbok.words.length})`);
  }

  // Layer rows are candidates for one image
  {
    const out = runLocal(['--q', 'walking', '--layers', 'pose']).stdout;
    assert.equal(out.split(ROWS_ARE_CANDIDATES).length - 1, 1, 'the candidate line is printed once');
    assert.ok(out.indexOf(ROWS_ARE_CANDIDATES) < out.indexOf('## Pose'), 'the candidate line comes before the layers');
  }
  assert.ok(!runLocal(['--q', nonsense]).stdout.includes(ROWS_ARE_CANDIDATES), 'no rows, no candidate line');
  assert.ok(!runLocal(['--q', 'walking', '--layers', 'pose', '--json']).stdout.includes(ROWS_ARE_CANDIDATES), 'JSON output is unchanged');
}

// In-process CLI checks: empty results, JSON shape, limit, errors, --help, --aliases, --mode.
{
  const emptyOut = runLocal(['--q', nonsense, '--layers', 'scene,pose']);
  assert.equal(emptyOut.status, 0, emptyOut.stderr);
  assert.match(emptyOut.stdout, /no match in any layer/);
  assert.ok(!/## /.test(emptyOut.stdout), 'a fully empty result prints one line, not layer headings');

  const limOut = runLocal(['--q', '코티지코어', '--layers', 'style,scene', '--limit', '2']);
  assert.match(limOut.stdout, /## Style\n.+ — .+/);
  assert.match(limOut.stdout, /## Scene\nno match/);
  assert.ok(limOut.stdout.split('\n').filter((l) => l.includes(' — ')).length <= 2, '--limit caps rows per layer');

  const jsonOut = runLocal(['--q', '신중식,찻집', '--json', '--limit', '3']);
  const json = JSON.parse(jsonOut.stdout);
  assert.deepEqual(json.query, ['신중식', '찻집']);
  assert.deepEqual(Object.keys(json.layers), SLUGS);
  for (const rows of Object.values(json.layers)) {
    assert.ok(rows.length <= 3);
    for (const r of rows) assert.deepEqual(Object.keys(r), ['token', 'aliases', 'culture', 'tags', 'looks', 'kind', 'score']);
  }

  assert.equal(runLocal(['--q', 'x', '--layers', 'nope']).status, 2);
  assert.equal(runLocal(['--q', 'x', '--culture', 'ZZ']).status, 2);
  assert.equal(runLocal([]).status, 2);

  const rndOut = runLocal(['--q', '고요', '--layers', 'scene,expression', '--random', '2', '--json']);
  for (const rows of Object.values(JSON.parse(rndOut.stdout).layers)) assert.equal(rows.length, 2);

  const help = runLocal(['--help']);
  assert.equal(help.status, 0, 'find_tokens --help exits 0');
  assert.match(help.stdout, /usage: node scripts\/find_tokens\.mjs/);

  const withAliases = runLocal(['--q', '시스루뱅', '--layers', 'hair-makeup', '--aliases']).stdout;
  const without = runLocal(['--q', '시스루뱅', '--layers', 'hair-makeup']).stdout;
  const propsOut = runLocal(['--q', '傘をさす', '--layers', 'pose']);
  assert.ok(/ \([^)]+\) \[/.test(withAliases), '--aliases prints the alias list');
  assert.ok(!/ \([^)]+\) \[/.test(without), 'the default output has no alias list');
  assert.ok(/ \[(look|item|gear|place)(, 소품 필요)?\]$/m.test(without), 'the kind (and 소품 필요) stays');
  const extractLineTokens = (t) => t.split('\n').filter((l) => l.includes(' — ')).map((l) => l.split(' — ')[0]);
  assert.deepEqual(extractLineTokens(without), extractLineTokens(withAliases), 'the same rows come out');
  assert.ok(extractLineTokens(without).length > 0 && without.includes('소품 필요') === withAliases.includes('소품 필요'), '소품 필요 is kept');
  assert.ok(/\[look(, 소품 필요)?\]/.test(propsOut.stdout));

  // Video mode search and filtering
  const vidRes = runLocal(['--mode', 'video', '--q', '카메라 고정,무음,머리카락 흔들림,달리 인', '--json']);
  assert.equal(vidRes.status, 0, vidRes.stderr);
  const vidJson = JSON.parse(vidRes.stdout);
  assert.deepEqual(Object.keys(vidJson.layers), VIDEO_SLUGS);
  assert.deepEqual(vidJson.looks, []);
  assert.deepEqual(vidJson.candidates, []);
  assert.ok(vidJson.layers['camera-motion'].some((r) => r.token === '카메라 고정'), 'video mode finds 카메라 고정');
  assert.ok(vidJson.layers['camera-motion'].some((r) => r.token === '달리 인'), 'video mode finds 달리 인');
  assert.ok(vidJson.layers['subject-motion'].some((r) => r.token === '머리카락 흔들림'), 'video mode finds 머리카락 흔들림');
  assert.ok(vidJson.layers['audio-cue'].some((r) => r.token === '무음'), 'video mode finds 무음');

  const stillRes = runLocal(['--mode', 'still', '--q', '카메라 고정', '--json']);
  assert.equal(stillRes.status, 0, stillRes.stderr);
  const stillJson = JSON.parse(stillRes.stdout);
  assert.deepEqual(Object.keys(stillJson.layers), STILL_SLUGS);
  assert.equal(Object.keys(stillJson.layers).includes('camera-motion'), false);

  assert.equal(runLocal(['--mode', 'video', '--layers', 'scene', '--q', '카페']).status, 2);
  assert.equal(runLocal(['--mode', 'nope', '--q', 'x']).status, 2);
  assert.equal(runLocalJson(['--q', 'CCD 카메라', '--json']).layers.optics?.[0]?.token, 'CCD 카메라');
}

// The card path in the block is the path read_look.mjs reads (documented command works as printed).
{
  const block = runLocal(['--q', '왕가위']).stdout;
  const cmd = block.match(/^new image: node (scripts\/read_look\.mjs) (\S+) (--outline), then /m);
  assert.ok(cmd);
  assert.ok(block.match(/^extract: node scripts\/read_look\.mjs \S+ (--facts), then --branch <A\|B\|C\|D> (--no-pairs)$/m), 'the extract path is printed');
  const captureReadLook = async (...args) => {
    let stdout = '';
    const origWrite = process.stdout.write;
    process.stdout.write = (chunk) => { stdout += String(chunk); return true; };
    try {
      const status = await runReadLook([cmd[2], ...args]);
      return { status, stdout };
    } finally {
      process.stdout.write = origWrite;
    }
  };
  const r1 = await captureReadLook(cmd[3]);
  const r2 = await captureReadLook('--branch', 'A', '--set', 'S1', '--pair', '1');
  const r3 = await captureReadLook('--facts');
  const r4 = await captureReadLook('--branch', 'A', '--no-pairs');
  assert.equal(r1.status, 0);
  assert.match(r1.stdout, /^# 王家卫 · 港风/m);
  assert.equal(r2.status, 0, 'the new-image path runs as printed');
  assert.equal(r3.status, 0, 'the extract path runs as printed');
  assert.equal(r4.status, 0);
}

// Two real spawnSync subprocess smoke checks: direct JSON CLI + symlinked CLI entry point.
{
  const directSmoke = runSubprocess(['--q', '503CW P45', '--json']);
  assert.equal(directSmoke.status, 0, directSmoke.stderr);
  assert.equal(JSON.parse(directSmoke.stdout).layers.optics?.[0]?.token, '503CW P45');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mpw-find-tokens-'));
  try {
    const link = path.join(tmp, 'find_tokens.mjs');
    fs.symlinkSync(cli, link);
    const linkSmoke = runSubprocess(['--q', '코모레비', '--layers', 'light', '--limit', '1'], link);
    assert.equal(linkSmoke.status, 0, linkSmoke.stderr);
    assert.match(linkSmoke.stdout, /## Light\n木漏れ日/);

    // Custom temp lexicon fixture under os.tmpdir() caches accurately and invalidates when modified.
    const fixDir = path.join(tmp, 'lex');
    fs.mkdirSync(fixDir);
    const fixScene = path.join(fixDir, 'scene.md');
    fs.writeFileSync(fixScene, '# Scene 토큰\n\n## KR\n| 토큰 | 별칭 | 문화권 | 태그 | 보이는 모습 | 종류 |\n| --- | --- | --- | --- | --- | --- |\n| 임시골목 | 골목길 | KR | 밤 | Quiet alley at dusk. | place |\n');
    assert.equal(loadLayer('scene', fixDir).rows[0].token, '임시골목');
    fs.writeFileSync(fixScene, '# Scene 토큰\n\n## KR\n| 토큰 | 별칭 | 문화권 | 태그 | 보이는 모습 | 종류 |\n| --- | --- | --- | --- | --- | --- |\n| 새벽골목 | 새벽길 | KR | 새벽 | Quiet alley at dawn with cool blue mist. | place |\n');
    assert.equal(loadLayer('scene', fixDir).rows[0].token, '새벽골목');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Search quality regressions: phrase splitting past weak looks hits, Latin word boundaries, English stopword cues, and Hangul stemming.
{
  // 1. Multi-word garment queries split past weak 10-point looks prose matches to return rich garment matches.
  for (const q of ['black leather jacket', 'black wool coat', 'white cotton shirt']) {
    const matches = search({ terms: [q], layers: ['outfit'] })[0].matches;
    assert.ok(matches.length >= 10, `${q} must return rich multi-token garment matches (got ${matches.length})`);
    assert.ok(matches[0].score >= 100, `${q} top match must combine multiple word hits (got score ${matches[0].score})`);
  }

  // 2. Single non-spaced Latin query terms (>= 3 chars) enforce word boundaries.
  const rainMatches = search({ terms: ['rain'] }).flatMap((l) => l.matches.map((m) => m.token));
  assert.ok(rainMatches.length > 0, 'rain still matches actual rain rows');
  for (const forbidden of ['Rainbow Lens Flare', 'Visible Film Grain', 'Mount Rainier']) {
    assert.ok(!rainMatches.includes(forbidden), `q="rain" must not match substring false-positive "${forbidden}"`);
  }

  // 3. Common English stopwords do not trigger false-positive still look card candidates.
  assert.deepEqual(findLookCandidates(['camera movement dolly in']), []);
  assert.deepEqual(findLookCandidates(['walking on wet street']), []);

  // 4. Hangul particle & adnominal stemming with left non-Hangul boundary on short stems.
  for (const q of ['웃는 표정', '밝게 웃는']) {
    const exprTokens = search({ terms: [q], layers: ['expression'] })[0].matches.map((m) => m.token);
    assert.ok(exprTokens.some((t) => ['Hollywood Smile', '눈웃음', '찐웃음', '웃참'].includes(t)), `${q} must match smile tokens`);
    assert.ok(!exprTokens.includes('무표정'), `${q} must never match 무표정`);
    assert.ok(!exprTokens.includes('썩소'), `${q} must never match 비웃는/썩소`);
  }
  const rainyNightScene = search({ terms: ['비가 내리는 밤'], layers: ['scene'] })[0].matches.slice(0, 6).map((m) => m.token);
  assert.ok(rainyNightScene.some((t) => ['雨巷', '雨のカフェ', '비 오는 창가'].includes(t)), `비가 내리는 밤 must match rain scene tokens (got ${rainyNightScene.join(', ')})`);
  const flowingAudio = search({ terms: ['흐르는 물'], layers: ['audio-cue'] })[0].matches.map((m) => m.token);
  assert.ok(flowingAudio.includes('水流潺潺'), '흐르는 물 stems 흐르는 -> 흐르 and matches 水流潺潺');
}

{
  const topTokens = (q, layer, limit = 3) =>
    search({ terms: [q], layers: [layer], cards: findLookCards([q]) })[0].matches.slice(0, limit).map((m) => m.token);

  for (const q of ['503CW P45', '핫셀 P45', '페이즈원 P45', '80mm CCD', '중형 CCD']) {
    const top3 = topTokens(q, 'optics', 3);
    assert.ok(top3.includes('503CW P45'), `${q} must rank 503CW P45 in optics top 3 (got ${top3.join(', ')})`);
  }
  const layerPositiveCases = [
    ['광택 아세테이트', 'props-nails', '광택 아세테이트 코트'],
    ['무반사 광학 렌즈', 'props-nails', '무반사 광학 렌즈 투과'],
    ['브러시드 메탈', 'props-nails', '브러시드 메탈 헤어라인'],
    ['유약 세라믹', 'props-nails', '유약 세라믹 광택층'],
    ['니트 울 잔털', 'outfit', '니트 울 잔털 퍼즈'],
    ['풀그레인 가죽', 'outfit', '풀그레인 가죽 모공결'],
    ['피부결 모공', 'hair-makeup', '피부결 모공 투과광'],
    ['연마 석재', 'scene', '연마 석재 매트 질감'],
    ['120mm 마크로', 'optics', 'Zeiss Makro-Planar 120mm f/4'],
    ['H3DII', 'optics', 'Hasselblad H3DII-39'],
    ['Leaf Aptus', 'optics', 'Leaf Aptus-II'],
    ['네거티브 필', 'light', '네거티브 필'],
    ['스트립박스', 'light', '스트립박스'],
    ['스크림 확산광', 'light', '스크림 확산광'],
    ['그레이징 라이트', 'light', '그레이징 라이트'],
    ['클램쉘 라이트', 'light', '클램쉘 라이트'],
    ['뷰티 디쉬', 'light', '뷰티 디쉬'],
  ];
  for (const [q, layer, token] of layerPositiveCases) {
    const top3 = topTokens(q, layer, 3);
    assert.ok(top3.includes(token), `${q} [${layer}] must include ${token} in top 3 (got ${top3.join(', ')})`);
  }
  const baselineConfusables = [
    ['CCD 카메라', 'CCD 카메라'],
    ['Hasselblad 503CW Provia', 'Hasselblad 503CW'],
    ['Phase One IQ4', 'Phase One IQ4'],
    ['스튜디오 화보', 'マミヤ RB67'],
  ];
  for (const [q, expectedFirst] of baselineConfusables) {
    const first = topTokens(q, 'optics', 1)[0];
    assert.equal(first, expectedFirst, `baseline rank-1 optics regression on "${q}": got ${first}`);
  }
}
