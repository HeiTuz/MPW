# Native image prompt examples

These files are original, text-only native prompt examples for distinct requests. Each is a layered prompt: one opening sentence, then `## ` layers that can be changed one at a time, with lines written as `token — sentence`.

| File | Request it answers |
|---|---|
| bookshop-opening.prompt.txt | A Korean bookshop opening poster with exact copy |
| greenhouse-portrait.prompt.txt | A documentary portrait of a greenhouse caretaker |
| teacup-still-life.prompt.txt | A handmade teacup still life |
| studio-portrait.prompt.txt | A studio headshot for a team page; the request gives no age or appearance, so the default person applies; no reference image |
| daily-selfie.prompt.txt | A front-camera morning selfie of a man; the request gives only his thirties and his own kitchen, no race or appearance, so the unified East Asian Identity formula fills it; no reference image |
| fashion-campaign-reference.prompt.txt | A trench coat campaign photo with two attached images: image 1 is the model, image 2 is the product |
| male-tailored-editorial.prompt.txt | A studio fashion editorial portrait of a man in tailored charcoal wool suiting; uses the male default Identity Reference and male lexicon tokens |
| seedream-cafe-portrait.prompt.txt | A Seedream 5.5 single-paragraph 35mm film cafe portrait using the 67-char hybrid identity-preservation clause and KR/CN/JP lexicon terms |
| seedream-p45-eyewear-catalog.prompt.txt | A Seedream 5.5 studio eyewear and wool knit catalog portrait shot on Hasselblad 503CW + 80mm + Phase One P45 CCD with negative fill, stripbox, and owner-bound physical materials |
| nano-banana-editorial-portrait.prompt.txt | A Nano Banana 2 editorial portrait using an imperative verb opener, single face-reference role sentence, Background/Midground/Foreground structure, and affirmative photorealism (`--engine nano-banana`) |
| gemini-omni-ref-video.prompt.txt | A Gemini Omni Flash reference-to-video motion clip assigning explicit style-key, character-sheet, and plate roles in plain English for silent external narration (`--engine gemini-omni`) |
| grok-video-rainy-neon.prompt.txt | A Grok Imagine Video image-to-video clip starting from `<IMAGE_0>` on a rain-slicked Shinjuku side street with handheld tracking and rain foley (`--engine grok-video`) |
| seedance-eyewear-i2v.prompt.txt | A Seedance 2.0 6-second studio eyewear commercial image-to-video clip starting from `@Image 1` with macro rail glide and specular lighting (`--engine seedance`) |
| veo-cinematic-dialogue.prompt.txt | A Veo 3.1 6-second 35mm cinema motion clip in a rainy Seoul cafe with 0s-3s/3s-6s timed beats, rack focus, and inline Korean dialogue (`--engine veo`) |

Photographs close with a `## Finish` layer (medium closer, realism line, anti-CG line from references/image/fixed-lines.md); GPT Image portraits carry the 3:4 frame and the Identity Reference proportion sentence, while Seedream flattens the scene into one heading-free paragraph with the 67-char hybrid identity clause (`--engine seedream`). The portrait requests show the rules in references/image/image-brief.md section 5, references/image/editorial/portrait-brief.md, and references/image/seedream-5-pro.md: a default person written inside the Identity Reference condition when the request gives none, no preservation wording without a reference, and numbered or hybrid reference rules when references exist.

No images or videos were generated for this set, and the examples make no claims about rendered results. All 14 prompts pass the clean-room validator's native text check under their matching `--engine` profile in `scripts/test_examples.mjs`. To repeat that check after integration, run:

```sh
node scripts/test_examples.mjs
```

The test invokes the matching native engine profile for each example. A pass checks prompt-text rules only; it does not attest to generation quality or output pixels.
