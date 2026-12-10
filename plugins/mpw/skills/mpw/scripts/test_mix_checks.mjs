#!/usr/bin/env node
// mix/* shapes the fixtures do not cover: what the one-name check skips (layer headings, the first line's medium or look phrase,
// the Finish closer, the Identity paragraph) and where a spaced phrase may stand. Text matching only; no image output is judged.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";

const codes = (text) => {
  const result = checkText(text, { profile: "native", surface: "s3", engine: "gpt-image" });
  return [...result.errors, ...result.warnings].map((item) => item.code).filter((code) => code.startsWith("mix/"));
};
const has = (text, code) => assert.ok(codes(text).includes(code), `${code} expected:\n${text}`);
const lacks = (text, code) => assert.ok(!codes(text).includes(code), `${code} not expected: ${codes(text).join(", ")}\n${text}`);

// A dictionary alias introducing the description is a gloss even on the token's own line.
const cameraLine = sentence => `A portrait in a garden.\n\n## Camera\n留白 — ${sentence}`;
has(cameraLine("Borrow the negative space of ink painting. Leave the right third clear."), "mix/renamed");
lacks(cameraLine("The cup sits at lower left; bare paper fills the upper two thirds."), "mix/renamed");
lacks(cameraLine('The poster reads "negative space" above the cup.'), "mix/renamed");
has("A portrait.\n\n## Light\n木漏れ日 — Dappled sunlight falls across her sleeve.", "mix/renamed");
// A layer heading in English is the layer's name, not a second name for the line-head thing (## Veranda over 縁側).
lacks("A quiet natural-light photograph of a cat napping on the wooden 縁側 of an old country house.\n\n## Veranda\n縁側 — Long wooden boards along the outside of the house, worn smooth.\ngarden edge — Moss and round stones lie below the 縁側.", "mix/renamed");
// The first line's medium phrase and the Finish closer name the medium, not a thing (compact digital camera beside the コンデジ line).
lacks("A Japanese everyday compact digital camera snapshot: a woman stands on a sunlit 商店街.\n\n## Optics\nコンデジ — A pocket compact with a tiny CCD sensor, sharp from front to back.\n白飛び — The sky clips to flat white.\n\n## Finish\nコンデジ — The whole frame reads as an everyday compact digital camera snapshot, not a fashion shoot.", "mix/renamed");
// A look card's first-line phrase may be the English name of a Style token (Tokyo noir beside 東京ノワール).
lacks("A rainy-night Tokyo noir film still shot on a large-sensor digital camera: a woman under a ビニール傘 in 歌舞伎町.\n\n## Style\n東京ノワール — Cold neon on black rain-slick streets.\npalette — Violet, cyan and black.", "mix/renamed");
// The scene part of the first line still counts: a paperback there is the 文庫本 under another name.
has("A natural-light photograph of a young woman reading a paperback by the window.\n\n## Props and nails\n文庫本 — A small book in a paper cover, held open in her left hand.\nnails — Short bare nails.", "mix/renamed");
// The Identity paragraph is a fixed formula: its 冷白皮 is not a second name for the 冷白瓷肌 base line.
lacks("A 1990s Hong Kong film still shot on tungsten cinema negative: a woman under a neon sign.\n\n## Identity Reference\nIf a model reference is provided, keep her own skin tone. If none is provided, she is a 22-year-old Chinese woman with a clean 下颌线 and 冷白皮.\n\n## Hair and makeup\n冷白瓷肌 — A semi-matte cool porcelain base with a faint satin glow only on the high points.\nface clear — The hair is tucked behind one ear.", "mix/renamed");

// One spaced phrase a line in Expression and Style; none elsewhere; two in one line is too many.
lacks("A natural-light photograph of a woman at a window seat.\n\n## Expression\n나른한 눈빛 — Her eyes rest past the lens, 눈꺼풀은 독서의 여운으로 아직 나른하다.\n\n## Style\n꾸안꾸 — The look reads as 힘 뺀 듯 갖춘 차림: soft neutrals and clean cuts.", "mix/line");
has("A natural-light photograph of a woman at a window seat.\n\n## Scene\n한옥 카페 — Dark beams overhead and 자갈 깔린 작은 마당 beyond the window.\nwindow — Wooden lattice divides the glass.", "mix/line");
has("A natural-light photograph of a woman at a window seat.\n\n## Expression\n멈칫 — 입술이 살짝 벌어지고 숨이 멎는다, her eyes up, 미간은 아직 편안한 채로 있다.\ngaze — She looks past the lens.", "mix/line");
// A long Expression phrase is built on a table phrase (눈꺼풀, 입술, 미간 …); one that is not is unlisted.
lacks("A natural-light photograph of a woman at a window seat.\n\n## Expression\n멈칫 — 입술이 살짝 벌어지고 미간은 편안하다, as if a sound pulled her out of the book.\ngaze — She looks past the lens.", "mix/unlisted");
has("A natural-light photograph of a woman at a window seat.\n\n## Expression\n멈칫 — 어깨가 굳고 숨이 잠깐 멎는다, as if a sound pulled her out of the book.\ngaze — She looks past the lens.", "mix/unlisted");

// Short Expression words are read too: a word no table, lexicon or card carries is unlisted, and a long phrase must carry every word of a table phrase.
has("A natural-light photograph of a woman at a window seat.\n\n## Expression\nwet eyes — Her 눈동자 trembles and her 슬픔 shows, her chin low.\ngaze — She looks past the lens.", "mix/unlisted");
has("A natural-light photograph of a woman at a window seat.\n\n## Expression\nsad face — Her chin drops and 표정이 아주 슬프고 몹시 외롭다, eyes on the floor.\ngaze — She looks past the lens.", "mix/unlisted");
lacks("A natural-light photograph of a woman at a window seat.\n\n## Expression\n멍때리기 — Her eyes rest on the window, 눈빛이 멍하고 차가운, as if she forgot the cup.\ngaze — She looks past the lens.", "mix/unlisted");
// Exact copy in quotes is the photo's or the user's text, not mixed-in words.
lacks("A natural-light photograph of a small shop front.\n\n## Scene\nshop sign — A white board over the door reads \"営業中\" in small black letters, the only text in the frame.\nchalkboard — A stand by the door reads \"오늘의 커피\" in chalk.", "mix/unlisted");
// Free KR/CN/JP mixing: photo terms and line heads from KR, CN and JP can be mixed freely across any scene culture without triggering mix/culture.
const finish = (realism, cg) => `\n\n## Finish\n${realism} — Ultra-realistic 8K photographic detail.\n${cg} — A real photograph, never an illustration, 3D render or CGI.`;
const optics = (word) => `A natural-light photograph of a woman by a window.\n\n## Optics\nclean color — Natural color with ${word} on the shirt that roll off smoothly.\nfocus — Her face is sharp.`;
const count = (text, code) => codes(text).filter((item) => item === code).length;
lacks(optics("高光") + finish("高精細", "実写"), "mix/culture");
lacks(optics("白飛び") + finish("극사실", "실사 촬영"), "mix/culture");
lacks(optics("高光") + finish("극사실", "실사 촬영"), "mix/culture");
lacks(optics("最暗部") + finish("高精細", "実写"), "mix/culture");
lacks(optics("高光"), "mix/culture");
const light = (...heads) => "\n\n## Light\n" + heads.map((head) => `${head} — Soft low sun.`).join("\n");
lacks(optics("白飛び").replace("clean color", "깨끗한 색").replace("focus —", "초점 —") + light("노을빛", "그림자", "역광"), "mix/culture");
lacks(optics("高光").replace("clean color", "自然な色").replace("focus —", "ピント —") + light("西日", "木漏れ日", "逆光"), "mix/culture");
// French tokens are fine in a Paris scene, and flagged in a non-French KR/CN/JP mixed prompt.
lacks("A street photograph of a young woman on the Seine embankment in Paris.\n\n## Outfit\nデニムジャケット — A snow-washed denim jacket.\n\n## Pose\nAdossée à la vitrine — Her back rests against a bookshop window.", "mix/culture");
has("A street photograph of a young woman in Seoul.\n\n## Pose\nAdossée à la vitrine — Her back rests against a bookshop window." + finish("극사실", "실사 촬영"), "mix/culture");
const jp = finish("高精細", "実写");
lacks(optics("过曝 and 噪点") + jp, "mix/culture");
lacks(optics("广角") + jp, "mix/culture");
lacks("A natural-light photograph of a woman by a window.\n\n## Optics\n高光 — Soft 高光 and 暗部, 过曝 and 死黑 and 白平衡 and 噪点 on the shirt.\nfocus — Her face is sharp." + jp, "mix/line");
has("A natural-light photograph of a woman by a window.\n\n## Optics\nfocus — 高光と暗部と過曝と黒つぶれと白平衡のバランスを取る。" + jp, "mix/line");

// A person photo ends in Finish; the contract ceiling and a drawn medium leave it out. The same prompt with its Finish layer has one mix/thin less.
const fixture = (name) => readFileSync(new URL(`./fixtures/prompt-checks/pass/${name}`, import.meta.url), "utf8");
const noFinish = fixture("mix-no-finish.txt");
const withFinish = fixture("mix-with-finish.txt");
const finishLayer = withFinish.slice(withFinish.indexOf("## Finish"));
assert.equal(count(noFinish, "mix/thin") - count(noFinish + "\n" + finishLayer, "mix/thin"), 1, "a Finish layer removes the missing-Finish warning");
const short = noFinish.split("\n\n").filter((block) => /^(?:A warm|## Identity|## Optics|## Camera)/u.test(block)).join("\n\n");
assert.ok(short.length < 2000);
const noFinishWarning = (text) => checkText(text, { profile: "native", surface: "s3", engine: "gpt-image" }).warnings.some((item) => /has no Finish layer/u.test(item.message));
assert.ok(noFinishWarning(noFinish) && !noFinishWarning(short), "under the 2,000-character contract ceiling no Finish layer is asked");
assert.ok(!noFinishWarning(noFinish.replace("A warm late-afternoon telephoto photograph", "A watercolor illustration")), "a drawn medium needs no Finish");

// KR/CN/JP heads mix freely (西日 in a Korean palace passes), while French-only heads in non-French prompts still warn; part-name checks still apply.
assert.equal(count(noFinish, "mix/culture"), 1, "only the French head Main en visière warns in noFinish");
assert.equal(count(noFinish.replace("西日", "sunset glow"), "mix/culture"), 1, "removing Japanese head leaves French head warning unchanged");
const qipao = "A natural-light photograph of a woman in a qipao.\n\n## Outfit\n旗袍 — A fitted ivory silk sheath with a high 立领.";
assert.equal(count(qipao, "mix/thin"), 0, "a part of the same layer and culture is enough");
assert.equal(count(qipao.replace("立领", "stand collar"), "mix/thin"), 1, "no part name at all");

// Person photos require KR/CN/JP Finish tokens (US/FR English Finish row warns regardless of scene culture), >=50% original-language line heads, and >=2 KR/CN/JP scripts.
const wrongRow = (text) => checkText(text, { profile: "native", surface: "s3", engine: "gpt-image" }).warnings.filter((item) => item.code === "mix/culture" && /US·FR English row/u.test(item.message)).length;
const portrait = (first, who, finishHeads = ["photograph", "photorealistic", "real photograph"]) => `${first}\n\n## Identity Reference\nIf none is provided, she is a 22-year-old ${who} woman with a clean jawline. In either case she has 8-head proportions.\n\n## Finish\n${finishHeads.map((head) => `${head} — A real photograph.`).join("\n")}`;
assert.equal(wrongRow(portrait("A studio headshot of a woman.", "East Asian")), 1, "East Asian row with the US Finish row");
assert.equal(wrongRow(portrait("A natural-light photograph of a woman in Seoul.", "Korean")), 1, "a Korean place with the US Finish row");
assert.equal(wrongRow(portrait("A natural-light photograph of a woman in New York.", "American")), 1, "even a New York person photo expects KR/CN/JP Finish under universal mixing");
assert.equal(wrongRow(portrait("A studio headshot of a woman.", "East Asian", ["실사", "극사실", "실사 촬영"])), 0, "the KR Finish row passes");
assert.equal(wrongRow(portrait("A studio headshot of a woman.", "American", ["写真", "高精細", "実写"])), 0, "the JP Finish row passes");

// 50% line-head threshold and >=2 KR/CN/JP scripts check:
const thinMessages = (text) => checkText(text, { profile: "native", surface: "s3", engine: "gpt-image" }).warnings.filter((item) => item.code === "mix/thin").map((item) => item.message);
assert.ok(thinMessages(portrait("A studio headshot of a woman.", "East Asian", ["실사", "극사실", "실사 촬영"])).some((m) => /only 1 KR\/CN\/JP script/u.test(m)), "Hangul alone triggers <2 scripts");
assert.ok(!thinMessages(portrait("A studio headshot of a woman.", "East Asian", ["실사", "극사실", "실사 촬영"]).replace("clean jawline", "clean 턱선, 小头")).some((m) => /KR\/CN\/JP script/u.test(m)), "Hangul + Han satisfies >=2 scripts in compact <8 line snippets");
assert.ok(thinMessages(noFinish.replace("西日", "late sun").replace("85mm 人像", "telephoto")).some((m) => /under 65%/u.test(m)), "fewer than 65% original-language line heads triggers mix/thin");
const sparseBody = portrait("A studio headshot of a woman.", "East Asian", ["실사", "극사실", "실사 촬영"])
  .replace("clean jawline", "clean 턱선, 小头")
  .replace("\n\n## Finish", "\n\n## Hair and makeup\n단발머리 — Dark brown hair.\n촉촉피부 — Soft skin.\n애교살 — Soft band.\n\n## Expression\n옅은 미소 — Calm smile.\n\n## Outfit\n맨투맨 — Gray cotton.\n\n## Pose\n짝다리 — Weight on one leg.\n\n## Light\n창빛 — Soft light.\n\n## Optics\n高光 — Soft light.\n\n## Finish");
assert.ok(thinMessages(sparseBody).some((m) => /under 50%/u.test(m)), "original-language heads with all-English line descriptions trigger mix/thin");

// A thing with part names (한복: 고름, 동정 …) called at a line head or in the first line but with none of the part names in the prompt gets one mix/thin;
// a part name anywhere, or no Outfit layer for a clothes part, takes it away.
const named = noFinish.replace("a thin white collar strip along the neckline", "a thin white 동정 along the neckline");
assert.equal(count(noFinish, "mix/thin") - count(named, "mix/thin"), 1, "one part name satisfies the owner");
assert.equal(count(noFinish, "mix/thin") - count(noFinish.replace(/## Outfit[\s\S]*?(?=## Pose)/u, ""), "mix/thin"), 1, "clothes parts are asked for only when there is an Outfit layer");
assert.equal(count(withFinish, "mix/thin"), 0);
assert.equal(checkText(withFinish).warnings.length, 0, "the properly mixed hanbok prompt has no warning at all");

// --source: the layer prompt a flattened prompt came from. Its line-head names and sentence words must survive the flattening; engine-levers.md §3.
const layers = readFileSync(new URL("./fixtures/prompt-checks/source/mix-dropped-layers.txt", import.meta.url), "utf8");
const dropped = (text, engine = "seedream", source = layers) => {
  const result = checkText(text, { profile: "native", surface: "s3", engine, sourceText: source });
  return result.warnings.filter((item) => item.code === "mix/dropped");
};
const kept = readFileSync(new URL("./fixtures/prompt-checks/pass/mix-dropped-kept.txt", import.meta.url), "utf8");
assert.equal(dropped(kept).length, 0, "every name kept, a Korean particle bent (창살이)");
assert.equal(dropped(kept.replace("낮은 쪽머리", "low chignon")).length, 1, "one name gone");
assert.match(dropped(kept.replace("낮은 쪽머리", "low chignon"))[0].message, /1 of \d+ original-language names/u);
// A name written under another alias of its dictionary row is reported with the alias it became (惆怅 → wistful).
const hk = "A woman in a 1990s film still.\n\n## Expression\n惆怅 — She looks far down the street, waiting.";
const renamedText = dropped("A 1990s film still of a woman with a wistful, waiting look far down the street.", "seedream", hk);
assert.equal(renamedText.length, 1);
assert.match(renamedText[0].message, /written under another name: 惆怅 → wistful/u);
// Exact copy in quotes in the layer prompt is the photo's text, not a name to keep; Finish and Identity wording is the engine's own.
assert.equal(dropped("A photograph of a woman beside a shop.", "seedream", "A photograph of a woman beside a shop.\n\n## Scene\nshop sign — A board reads \"営業中\" over the door.\n\n## Finish\n실사 — A real photograph.").length, 0);
// Midjourney and Soul cut sentences to phrases: only the line heads are read there, a name inside a sentence is not.
const sentenceName = "A photograph of a woman.\n\n## Outfit\nwhite shirt — A crisp shirt with a thin 동정 along the neckline.";
assert.equal(dropped("a woman in a white shirt", "midjourney", sentenceName).length, 0);
assert.equal(dropped("a woman in a white shirt", "seedream", sentenceName).length, 1);
assert.equal(dropped("a woman in a hanbok", "soul", "A woman.\n\n## Outfit\n한복 — A short ivory jacket over a full skirt.").length, 1);
// Those cut each layer to one phrase: a layer is dropped only when none of its names is left, so one name of two in a layer passes and a layer with none is reported.
const twoNames = "A woman.\n\n## Hair and makeup\n王家卫 — A loose perm.\n豆沙唇 — A muted rosy-brown lip.\n\n## Outfit\n吊带裙 — A silk slip dress.";
assert.equal(dropped("a woman in a loose 王家卫 perm and a 吊带裙", "soul", twoNames).length, 0, "one of two names kept in a layer");
const lostLayer = dropped("a woman in a loose perm and a 吊带裙", "midjourney", twoNames);
assert.equal(lostLayer.length, 1);
assert.match(lostLayer[0].message, /1 of 2 layers/u);
assert.equal(dropped("a woman in a loose perm and a slip dress", "soul", twoNames)[0].message.match(/2 of 2 layers/u)?.length, 1);
// Nano Banana may gloss original-language words: not read, and the result says so.
const nano = checkText("A woman in a hanbok.", { profile: "native", surface: "s3", engine: "nano-banana", sourceText: "A woman.\n\n## Outfit\n한복 — A short ivory jacket." });
assert.ok(!nano.warnings.some((item) => item.code === "mix/dropped") && nano.scope.unchecked.includes("source_original_language_names"));
// No source, no check.
assert.equal(checkText("A woman in a hanbok.", { profile: "native", surface: "s3", engine: "seedream" }).warnings.filter((item) => item.code === "mix/dropped").length, 0);
// The CLI: a source with no flattening engine, or an unreadable one, is reported instead of silently ignored.
const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL("./check_prompt.mjs", import.meta.url)), ...args], { encoding: "utf8", input: "A woman in a hanbok." });
const noEngine = JSON.parse(cli("--source", "x.txt").stdout);
assert.ok(noEngine.errors.some((item) => item.code === "input/flag" && /--engine/u.test(item.message)));
const missing = JSON.parse(cli("--engine", "seedream", "--source", "/nonexistent/layers.txt").stdout);
assert.ok(missing.errors.some((item) => item.code === "input/unreadable"));

// Single-letter ASCII prefixes on CJK lexicon tokens (T존 파우더링, Cゾーンハイライト) stay intact in sentences instead of triggering mix/unlisted.
lacks("A natural-light portrait photograph of a woman by a window.\n\n## Hair and makeup\n물광 피부 — A thin glossy base with T존 파우더링 across the forehead and nose and Cゾーンハイライト on the outer cheekbone.", "mix/unlisted");
// Non-lip base concealing lines (입가 컨실링) and Pore-Blur Primer do not false-trigger slot-dup or skin-repeat.
const baseConcealCheck = checkText(
  "A natural-light portrait photograph of a woman by a window.\n\n## Hair and makeup\n물광 피부 — A thin glossy base leaves a soft wet sheen.\n입가 컨실링 — The discoloured skin immediately outside the mouth corners blends into the surrounding base; pigment stops at the lip edge.\nPore-Blur Primer — Pore openings catch less shadow in the primed area while surrounding skin stays unretouched.\n그라데이션 립 — Lip color is pressed into the center of the lips and blurred outward.\n\n## Finish\n극사실 — 8K ultra-detailed photographic realism: real skin pores, real fabric weave, real surface wear.",
  { profile: "native", surface: "s3", engine: "gpt-image" },
);
assert.equal(baseConcealCheck.warnings.filter((w) => w.code === "coherence/slot-dup").length, 0, "입가 컨실링 must not trigger coherence/slot-dup");
assert.equal(baseConcealCheck.warnings.filter((w) => w.code === "portrait/skin-repeat").length, 0, "Pore-Blur Primer must not trigger portrait/skin-repeat");

// 1. Distinct-token diversity floor in inspectEngineMix (seedream & soul): repeating one token 18x triggers mix/thin.
{
  const repeatedSeedream = `A natural-light portrait photograph of a woman by a window with ${Array(18).fill("高光").join(" and ")} plus soft 윤기 and calm やわらかい影 in a candid frame.`;
  const repCheck = checkText(repeatedSeedream, { profile: "native", surface: "s3", engine: "seedream" });
  assert.ok(repCheck.warnings.some((w) => w.code === "mix/thin" && /distinct original-language word/u.test(w.message)), "repeated 高光 x18 must trigger mix/thin diversity floor on seedream");

  const repeatedSoul = `A natural-light portrait photograph of a woman by a window with ${Array(8).fill("高光").join(" and ")} plus soft 윤기 and calm やわらかい影.`;
  const soulCheck = checkText(repeatedSoul, { profile: "native", surface: "s3", engine: "soul" });
  assert.ok(soulCheck.warnings.some((w) => w.code === "mix/thin" && /distinct original-language word/u.test(w.message)), "repeated 高光 x8 must trigger mix/thin diversity floor on soul");

  const diverseSeedream = "A natural-light portrait photograph of a woman by a window with 물광 피부, 로우번, 옅은 미소, 눈빛이 아련하다, やわらかい影, 空気感, smooth 高光, open 暗部, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail, not an illustration.";
  const divCheck = checkText(diverseSeedream, { profile: "native", surface: "s3", engine: "seedream" });
  assert.equal(divCheck.warnings.filter((w) => w.code === "mix/thin").length, 0, `diverse seedream must not trigger mix/thin: ${JSON.stringify(divCheck.warnings)}`);
}

// 2. Body 3-script check independent of Keep 参考人物の顔… (seedream) and ## Identity Reference (gpt-image).
{
  const seedreamNoBodyKana = "A natural-light portrait photograph of a woman by a window. Keep 参考人物の顔・肤色・年龄・体型 as-is (原貌、无美颜); take no 服装・髪型・背景・姿势・光 from it. She wears 물광 피부, 로우번, 옅은 미소, 무지 티셔츠, 정면 응시, 자연광, smooth 高光, open 暗部, 低饱和, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail.";
  const sdNoKanaCheck = checkText(seedreamNoBodyKana, { profile: "native", surface: "s3", engine: "seedream" });
  assert.ok(sdNoKanaCheck.warnings.some((w) => w.code === "mix/thin" && /only 2 KR\/CN\/JP script/u.test(w.message)), "Keep 参考人物の顔 must not mask 0 Kana in seedream body");

  const sdShortKeepNoKana = "A natural-light portrait photograph of a woman by a window. Keep 参考人物の顔 and skin tone. She wears 물광 피부, 로우번, 옅은 미소, 무지 티셔츠, 정면 응시, 자연광, smooth 高光, open 暗部, 低饱和, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail.";
  const sdShortCheck = checkText(sdShortKeepNoKana, { profile: "native", surface: "s3", engine: "seedream" });
  assert.ok(sdShortCheck.warnings.some((w) => w.code === "mix/thin" && /only 2 KR\/CN\/JP script/u.test(w.message)), "short Keep 参考人物の顔 must not mask 0 Kana in seedream body");

  const sdWithBodyKana = seedreamNoBodyKana.replace("자연광", "やわらかい影");
  const sdKanaCheck = checkText(sdWithBodyKana, { profile: "native", surface: "s3", engine: "seedream" });
  assert.equal(sdKanaCheck.warnings.filter((w) => w.code === "mix/thin").length, 0, `seedream with real body Kana passes: ${JSON.stringify(sdKanaCheck.warnings)}`);

  const gptNoBodyHan = [
    "A natural-light studio portrait photograph of a woman.",
    "",
    "## Identity Reference",
    "If none is provided, she is a 22-year-old Korean woman with 小脸, 直角肩 and 天鹅颈.",
    "",
    "## Hair and makeup",
    "로우번 — Neat hair with soft 윤기.",
    "물광 피부 — Thin dewy finish with clean 윤기.",
    "",
    "## Expression",
    "무표정 — Calm gaze; 표정이 담담하다.",
    "",
    "## Outfit",
    "무지 티셔츠 — Plain gray cotton with soft バストアップ drape.",
    "",
    "## Pose",
    "정면 응시 — Upright posture with calm バストアップ balance.",
    "",
    "## Scene",
    "창가 — Bright window with soft 윤기.",
    "",
    "## Light",
    "자연광 — Soft light with clean 윤기.",
    "",
    "## Optics",
    "선예도 — Crisp detail with clean 윤기 and soft 컨트라스트.",
    "",
    "## Camera",
    "バストアップ — Vertical 3:4 bust frame at 눈높이 촬영 eye level.",
    "",
    "## Finish",
    "실사 — The whole frame reads as a real studio photograph.",
    "극사실 — Ultra-realistic 8K photographic detail.",
    "실사 촬영 — A real photograph, never an illustration.",
  ].join("\n");
  const gptNoHanCheck = checkText(gptNoBodyHan, { profile: "native", surface: "s3", engine: "gpt-image" });
  assert.ok(gptNoHanCheck.warnings.some((w) => w.code === "mix/thin" && /only 2 KR\/CN\/JP script/u.test(w.message)), "Han inside ## Identity Reference must not mask 0 Han in gpt-image body");

  const gptWithBodyHan = gptNoBodyHan.replace("Crisp detail with clean 윤기", "Crisp detail with smooth 高光");
  const gptHanCheck = checkText(gptWithBodyHan, { profile: "native", surface: "s3", engine: "gpt-image" });
  assert.equal(gptHanCheck.warnings.filter((w) => w.code === "mix/thin" && /KR\/CN\/JP script/u.test(w.message)).length, 0, "gpt-image with Han in body passes 3-script check");
}

// 3. Seedream unlisted CJK (mix/unlisted) and traditional garment/architecture 부분 part-word checks (mix/thin).
{
  const seedreamUnlisted = "A natural-light portrait photograph of a woman with 가짜어휘, 虚构词, 물광 피부, 로우번, 옅은 미소, 눈빛이 아련하다, やわらかい影, 空気感, smooth 高光, open 暗部, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail.";
  const unlistedRes = checkText(seedreamUnlisted, { profile: "native", surface: "s3", engine: "seedream" });
  assert.ok(unlistedRes.warnings.some((w) => w.code === "mix/unlisted" && /가짜어휘/u.test(w.message)), "seedream fabricated CJK triggers mix/unlisted");

  const seedreamQuoted = 'A natural-light portrait photograph of a woman beside a sign reading "가짜어휘" legible and appearing once, with 물광 피부, 로우번, 옅은 미소, 눈빛이 아련하다, やわらかい影, 空気感, smooth 高光, open 暗部, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail.';
  const quotedRes = checkText(seedreamQuoted, { profile: "native", surface: "s3", engine: "seedream" });
  assert.equal(quotedRes.warnings.filter((w) => w.code === "mix/unlisted").length, 0, "quoted copy in seedream does not trigger mix/unlisted");

  const seedreamHanbokNoParts = "A natural-light portrait photograph of a woman wearing a 한복 in a courtyard with 물광 피부, 로우번, 옅은 미소, 눈빛이 아련하다, やわらかい影, 空気感, smooth 高光, open 暗部, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail.";
  const noPartsRes = checkText(seedreamHanbokNoParts, { profile: "native", surface: "s3", engine: "seedream" });
  assert.ok(noPartsRes.warnings.some((w) => w.code === "mix/thin" && /한복 is called, but none of its part names/u.test(w.message)), "seedream 한복 without 고름/동정 triggers mix/thin");

  const seedreamHanbokWithParts = seedreamHanbokNoParts.replace("wearing a 한복", "wearing a 한복 with a white 동정 and tied 고름");
  const withPartsRes = checkText(seedreamHanbokWithParts, { profile: "native", surface: "s3", engine: "seedream" });
  assert.equal(withPartsRes.warnings.filter((w) => w.code === "mix/thin").length, 0, `seedream 한복 with 동정/고름 passes: ${JSON.stringify(withPartsRes.warnings)}`);
}

// 4. Parenthetical English-CJK gloss duplication (mix/renamed) in gpt-image.
{
  const hairPrompt = (sentence) => `A natural-light portrait photograph of a woman.\n\n## Hair and makeup\nhair — ${sentence}`;
  has(hairPrompt("Her hair is gathered in a sleek low bun (로우번) at the nape."), "mix/renamed");
  has(hairPrompt("Her hair is gathered in a 로우번 (low bun) at the nape."), "mix/renamed");
  lacks(hairPrompt("Her hair is gathered in a 로우번 at the nape."), "mix/renamed");
  lacks(hairPrompt("Her hair is gathered in a 로우번 (pinned at the nape)."), "mix/renamed");
}

// 5. Seedream ref=face-only vs ref=keep body-ratio & face-leak contract, plus minor-safety on new glamour/curve tokens.
{
  const faceOnlyClause = "Keep 参考人物の顔・肤色・年龄 as-is (原貌、无美颜); take no 体型・服装・髪型・背景・姿势・光 from it.";
  const refKeepClause = "Keep 参考人物の顔・肤色・年龄・体型 as-is (原貌、无美颜); take no 服装・髪型・背景・姿势・光 from it.";
  const bodyTail = "She has 8-head proportions with 직각어깨 and 슬림 글래머 silhouette in a fitted knit with 허리 다트 밀착, 물광 피부, 로우번, 옅은 미소, やわらかい影, 空気感, smooth 高光, open 暗部, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail.";

  // ref=face-only allows body-ratio descriptions and strips the clause cleanly without mix/unlisted or mix/thin masking.
  const faceOnlyRes = checkText(`A natural-light portrait photograph of a woman by a window. ${faceOnlyClause} ${bodyTail}`, { profile: "native", surface: "s3", engine: "seedream" });
  assert.equal(faceOnlyRes.warnings.filter((w) => w.code === "portrait/identity-leak").length, 0, `ref=face-only must allow body-ratio: ${JSON.stringify(faceOnlyRes.warnings)}`);
  assert.equal(faceOnlyRes.warnings.filter((w) => w.code === "mix/unlisted").length, 0, `ref=face-only must not trigger mix/unlisted: ${JSON.stringify(faceOnlyRes.warnings)}`);

  // ref=face-only still warns on face-geometry / age / complexion leaks.
  const faceOnlyLeakRes = checkText(`A natural-light portrait photograph of a 24-year-old woman with 小脸 and 冷白皮. ${faceOnlyClause} ${bodyTail}`, { profile: "native", surface: "s3", engine: "seedream" });
  const faceLeak = faceOnlyLeakRes.warnings.find((w) => w.code === "portrait/identity-leak");
  assert.ok(faceLeak && /age/u.test(faceLeak.message) && /facial-geometry/u.test(faceLeak.message) && /natural-complexion/u.test(faceLeak.message), `ref=face-only must still flag face/age/complexion leaks: ${JSON.stringify(faceOnlyLeakRes.warnings)}`);
  assert.ok(!/body-ratio/u.test(faceLeak.message), `ref=face-only must not include body-ratio in leak list: ${faceLeak.message}`);

  // ref=keep still blocks body-ratio descriptions.
  const refKeepRes = checkText(`A natural-light portrait photograph of a woman by a window. ${refKeepClause} ${bodyTail}`, { profile: "native", surface: "s3", engine: "seedream" });
  assert.ok(refKeepRes.warnings.some((w) => w.code === "portrait/identity-leak" && /body-ratio/u.test(w.message)), `ref=keep must still flag body-ratio: ${JSON.stringify(refKeepRes.warnings)}`);

  // Minor-safety blocks new glamour/curve body tokens when combined with minor/student cues.
  for (const token of [
    "슬림 글래머", "볼륨 체형", "풍만한 곡선 체형", "沙漏身材", "微胖丰腴", "グラマー体型",
    "soft hourglass curves", "full-figured silhouette", "glamour-curvy", "hourglass",
    "개미허리", "애플힙", "꿀벅지", "걸그룹 다리", "황금비율 실루엣",
    "蚂蚁腰", "A4腰", "漫画腰", "蜜桃臀", "女团腿", "蜜大腿", "筷子腿",
  ]) {
    const minorCheck = checkText(`A candid portrait of a high school student with ${token} standing by a window.`, { profile: "native", surface: "s3", engine: "seedream" });
    assert.ok(minorCheck.errors.some((e) => e.code === "portrait/minor-safety"), `minor-safety must reject "${token}" with minor/student cue`);
  }

  // 체형·Identity token (슬림 글래머) placed in ## Pose outside ## Identity Reference triggers portrait/identity-leak.
  const poseBodyLeak = checkText(
    "A natural-light portrait photograph of a woman.\n\n## Identity Reference\nIf a model reference is provided, keep her own skin tone.\n\n## Pose\n슬림 글래머 — Standing by a window with weight shifted onto one hip.",
    { profile: "native", surface: "s3", engine: "gpt-image" },
  );
  assert.ok(poseBodyLeak.warnings.some((w) => w.code === "portrait/identity-leak" && /body-ratio/u.test(w.message)), `슬림 글래머 in ## Pose must trigger portrait/identity-leak: ${JSON.stringify(poseBodyLeak.warnings)}`);

  // Partial-reference couple in Seedream (Use Image 1 only for one person + second person described) must NOT false-positive portrait/identity-leak.
  const partialCouple = "A candid cafe photograph of a couple sitting by a window. Use Image 1 only for the woman's face and skin tone; keep her expression natural. Beside her sits a 28-year-old Korean man with a broad muscular build and tan skin, wearing a charcoal knit, with 물광 피부, 로우번, 옅은 미소, やわらかい影, 空気感, smooth 高光, open 暗部, 胶片颗粒, 标准至中长焦 lens, 虚化, 실사 detail.";
  const coupleRes = checkText(partialCouple, { profile: "native", surface: "s3", engine: "seedream" });
  assert.equal(coupleRes.warnings.filter((w) => w.code === "portrait/identity-leak").length, 0, `partial-ref couple in Seedream must not false-positive portrait/identity-leak: ${JSON.stringify(coupleRes.warnings)}`);
}

console.log("mix checks: one-name skips (heading, medium phrase, closer, Identity), spaced-phrase places, Expression phrases, quoted copy, photo-term columns and the --source flattening check pass; image output NOT RUN.");
