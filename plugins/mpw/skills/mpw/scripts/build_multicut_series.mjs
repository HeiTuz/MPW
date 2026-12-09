#!/usr/bin/env node
// Deterministic product multi-cut series builder implementing references/image/product-multicut-consistency.md.
// Produces one separate-image prompt per cut, enforces construction lock, authorized colorway scope, PDP detail-cut rules,
// white-studio vs custom staging, keeps QC/delivery metadata out of prompt prose, and validates the JSONL manifest via checkManifest.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkManifest } from "./check_prompt.mjs";

const SUPPORTED_ENGINES = new Set(["gpt-image", "seedream", "nano-banana", "flux", "midjourney"]);
const HEX_COLOR_RE = /#[0-9a-f]{3,8}\b/iu;
const DETAIL_ROLE_RE = /\b(?:closeup|close-up|detail|pdp|macro|hinge|seam|stitch|hardware|clasp|weave|label)\b/iu;
const LIGHT_COLORWAY_RE = /\b(?:white|ivory|cream|off-white|ecru|bone|alabaster|pearl|chalk|porcelain|oat|milk)\b|화이트|아이보리|크림|백색/iu;
const GLOSSY_FINISH_RE = /\b(?:polished|gloss(?:y)?|clear-coat|lacquer|crystal|glass|mirror|chrome|patent|vitrified|glazed|satin|silk)\b|광택|유약/iu;

const FLUX_BRAND_REWRITES = [
  [/\b(?:Hasselblad(?:\s+\S+)?|Phase\s+One(?:\s+\S+)?|Leaf\s+Aptus(?:-II)?|Fujifilm\s+GFX(?:\s*\S+)?|Mamiya(?:\s+\S+)?|Pentax\s+67|Rolleiflex(?:\s+\S+)?|Contax\s+645)\b/giu, "medium-format studio optics"],
  [/\b(?:(?:Carl\s+)?Zeiss(?:\s+(?:Makro-)?Planar|\s+Sonnar|\s+Biogon|\s+Distagon|\s+Tessar)?|Summicron|Summilux|Noctilux|Takumar|Zuiko|Nikkor|Rokkor|Cooke)(?:\s+\d+mm(?:\s*f\/[\d.]+)?)?\b/giu, "flat-field studio prime glass"],
  [/\b(?:Sony|Canon|Nikon|Leica|Olympus|Contax|Yashica|Ricoh|Minolta|ARRI|RED|Bolex)(?:\s+[A-Z0-9][\w/-]*)?\b/giu, "high-acuity studio capture"],
  [/\b(?:Kodak|Fujifilm|Fuji|Portra|Ektachrome|Ektar|Tri-X|T-Max|Ilford|HP5|Delta|CineStill|Vision3|Polaroid|Instax|Holga|Lomography)(?:\s+[A-Z0-9][\w/-]*)?\b/giu, "neutral studio color reproduction"],
];

const CUT_PRESETS = {
  front: {
    role: "front",
    framing: "Centered straight-on frontal full-product view at level product height, showing full left-to-right symmetry and true silhouette proportions with clean margin around all edges.",
    isDetail: false,
  },
  "three-quarter": {
    role: "three-quarter",
    framing: "45-degree three-quarter studio angle revealing front plane, side depth, structural profile, and dimensional thickness in one clear full-product view.",
    isDetail: false,
  },
  side: {
    role: "side",
    framing: "Clean 90-degree lateral profile view showing exact side silhouette, depth proportion, structural alignment, and edge contour from end to end.",
    isDetail: false,
  },
  back: {
    role: "back",
    framing: "Straight-on rear full-product view showing back construction, rear seams or hardware placement, and true overall proportions.",
    isDetail: false,
  },
  detail: {
    role: "detail",
    framing: "Buyer-decision PDP close-up cut focused on construction joinery, seams, hardware, closure, edge bevel, and surface material finish at readable scale with true color and texture fidelity, not an abstract decorative macro.",
    isDetail: true,
  },
  context: {
    role: "context",
    framing: "Clean functional scale-and-stance cut resting naturally on a minimal studio support plane to show real-world resting posture, weight balance, and dimensional scale without distracting clutter.",
    isDetail: false,
  },
  "flat-lay": {
    role: "flat-lay",
    framing: "Orthographic 90-degree overhead flat-lay view aligned cleanly to the frame edges, displaying complete layout geometry and component proportion without perspective keystone.",
    isDetail: false,
  },
};

const DEFAULT_DELEGATED_ROLES = ["front", "three-quarter", "detail", "context", "side", "back"];

function ensurePeriod(s) {
  const trimmed = String(s ?? "").trim();
  if (!trimmed) return "";
  return /[.!?]$/u.test(trimmed) ? trimmed : `${trimmed}.`;
}

function capitalizeFirst(s) {
  const trimmed = String(s ?? "").trim();
  if (!trimmed) return "";
  if (/^[a-z]/u.test(trimmed)) return trimmed[0].toUpperCase() + trimmed.slice(1);
  return trimmed;
}

function sanitizeFluxProse(text) {
  let out = String(text ?? "");
  for (const [re, rep] of FLUX_BRAND_REWRITES) {
    out = out.replace(re, rep);
  }
  out = out
    .replace(/,\s*not an abstract decorative macro/giu, "")
    .replace(/\band no external logos\b/giu, "and clean unbranded exterior surfaces")
    .replace(/\bno external logos\b/giu, "clean unbranded exterior surfaces")
    .replace(/\bwithout distracting clutter\b/giu, "in an uncluttered studio field")
    .replace(/\bwithout perspective keystone\b/giu, "with true parallel edge geometry")
    .replace(/\bwithout\s+([^,.;]+)/giu, "keeping clean surfaces free from $1")
    .replace(/\s{2,}/gu, " ")
    .trim();
  return out;
}

function slugify(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9\u3131-\uD79D\u4E00-\u9FFF\u3040-\u30FF]+/gu, "-")
    .replace(/^-+|-+$/gu, "") || "item";
}

function parseCutSpec(raw, idx) {
  if (typeof raw === "object" && raw !== null) {
    const role = String(raw.role ?? `cut-${idx + 1}`).trim();
    const preset = CUT_PRESETS[role.toLowerCase()];
    const framing = String(raw.framing ?? preset?.framing ?? "").trim();
    if (!framing) throw new Error(`Cut ${idx + 1} ("${role}") must specify framing or use a known preset (${Object.keys(CUT_PRESETS).join(", ")}).`);
    const detailFocus = raw.detailFocus ? String(raw.detailFocus).trim() : null;
    return {
      role,
      framing: ensurePeriod(capitalizeFirst(framing)),
      detailFocus,
      focusEmbedded: Boolean(!detailFocus || framing.toLowerCase().includes(detailFocus.toLowerCase())),
      isDetail: Boolean(raw.isDetail ?? preset?.isDetail ?? DETAIL_ROLE_RE.test(role)),
    };
  }
  const text = String(raw ?? "").trim();
  if (!text) throw new Error(`Cut ${idx + 1} cannot be empty.`);
  const colonIdx = text.indexOf(":");
  if (colonIdx > 0) {
    const role = text.slice(0, colonIdx).trim();
    const custom = text.slice(colonIdx + 1).trim();
    const cleanCustom = custom.replace(/[.!?]+$/u, "").trim();
    const preset = CUT_PRESETS[role.toLowerCase()];
    const isDetail = Boolean(preset?.isDetail || DETAIL_ROLE_RE.test(role));
    let framing;
    if (isDetail) {
      if (cleanCustom.length >= 48) {
        framing = ensurePeriod(capitalizeFirst(cleanCustom));
      } else if (preset) {
        framing = ensurePeriod(`${preset.framing.replace(/\.$/u, "")}, specifically emphasizing ${cleanCustom}`);
      } else {
        framing = ensurePeriod(`Buyer-decision PDP close-up cut focused on ${cleanCustom} at readable inspection scale`);
      }
      return {
        role,
        framing,
        detailFocus: cleanCustom,
        focusEmbedded: true,
        isDetail: true,
      };
    }
    framing =
      preset && cleanCustom.length < 48
        ? ensurePeriod(`${preset.framing.replace(/\.$/u, "")}, specifically emphasizing ${cleanCustom}`)
        : ensurePeriod(capitalizeFirst(cleanCustom));
    return {
      role,
      framing,
      detailFocus: null,
      focusEmbedded: true,
      isDetail: false,
    };
  }
  const preset = CUT_PRESETS[text.toLowerCase()];
  if (preset) {
    return { ...preset, detailFocus: null, focusEmbedded: false };
  }
  return {
    role: `cut-${idx + 1}`,
    framing: ensurePeriod(capitalizeFirst(text)),
    detailFocus: null,
    focusEmbedded: true,
    isDetail: DETAIL_ROLE_RE.test(text) || /\b(?:joinery|closure|bevel)\b/iu.test(text),
  };
}

function buildStagingSentence({
  staging = "white",
  contactShadow = false,
  background = "",
  lighting = "",
  cutRole = "",
  isLightColorway = false,
  engine = "gpt-image",
}) {
  const isFlux = engine === "flux";
  const isContextCut = String(cutRole ?? "").trim().toLowerCase() === "context";
  const negativeFillTail = isLightColorway
    ? ", paired with subtle dark negative-fill flags outside the frame for crisp edge-contour separation against the pure-white background"
    : "";

  if (background || lighting) {
    const bg = background
      ? ensurePeriod(isFlux ? sanitizeFluxProse(background) : background)
      : isFlux
        ? "Placed against a clean neutral studio backdrop with an uncluttered open field."
        : "Set against a clean neutral studio backdrop with zero extraneous props.";
    const lt = lighting
      ? ensurePeriod(isFlux ? sanitizeFluxProse(lighting) : lighting)
      : "Lit by controlled diffused studio softboxes for accurate color and material separation.";
    return `${bg} ${lt}`.trim();
  }
  if (engine === "seedream") {
    const seedreamAir = " inside clean studio 空気感";
    if (staging === "neutral-studio" && !background && !lighting) {
      return `Set on a clean matte neutral-gray studio sweep with no extra props${seedreamAir}, lit by a large diffused key softbox, subtle negative fill, and a narrow rim stripbox that reveals crisp edge geometry and true material reflectance.`;
    }
    if (staging === "white" && !background && !lighting) {
      if (isContextCut) {
        return `Set directly on a seamless pure-white studio sweep free of extraneous props or environmental depth${seedreamAir}, lit by soft even frontal studio light with a faint natural contact shadow grounding the resting base${negativeFillTail}.`;
      }
      const shadowClause = contactShadow
        ? "with only a faint natural contact shadow directly beneath the resting base"
        : "with a clean shadowless pure-white floor finish";
      return `Set against a seamless pure-white background without props, gradient, or environmental depth${seedreamAir}, lit by soft even frontal studio light ${shadowClause}${negativeFillTail}.`;
    }
  }
  if (staging === "neutral-studio") {
    return isFlux
      ? "Placed on a clean matte neutral-gray studio sweep in an uncluttered frame, lit by a large diffused key softbox, controlled shadow-side negative fill, and a narrow rim stripbox that reveals crisp edge geometry and true material reflectance."
      : "Set on a clean matte neutral-gray studio sweep with no extra props, lit by a large diffused key softbox, subtle negative fill, and a narrow rim stripbox that reveals crisp edge geometry and true material reflectance.";
  }
  if (staging === "white") {
    if (isContextCut) {
      return isFlux
        ? `Placed directly on a seamless pure-white studio sweep in an open uncluttered field, lit by soft even frontal studio illumination with a faint natural contact shadow grounding the resting base${negativeFillTail}.`
        : `Set directly on a seamless pure-white studio sweep free of extraneous props or environmental depth, lit by soft even frontal studio light with a faint natural contact shadow grounding the resting base${negativeFillTail}.`;
    }
    const shadowClause = contactShadow
      ? isFlux
        ? "with a faint natural contact shadow directly beneath the resting base"
        : "with only a faint natural contact shadow directly beneath the resting base"
      : "with a clean shadowless pure-white floor finish";
    return isFlux
      ? `Placed against a seamless pure-white studio backdrop in an open uncluttered field, lit by soft even frontal studio illumination ${shadowClause}${negativeFillTail}.`
      : `Set against a seamless pure-white background without props, gradient, or environmental depth, lit by soft even frontal studio light ${shadowClause}${negativeFillTail}.`;
  }
  throw new Error(`Unsupported staging "${staging}". Expected "white" or "neutral-studio" (or pass custom background/lighting).`);
}

function resolveFramingForCut(cut, { isWhiteStaging, isFlux }) {
  const isContextDefault =
    cut.role.toLowerCase() === "context" && cut.framing === CUT_PRESETS.context.framing;
  if (isContextDefault && isWhiteStaging) {
    return isFlux
      ? "Clean functional scale-and-stance cut showing the product resting naturally upright on the pure-white studio sweep so real-world resting posture, weight balance, and dimensional scale read clearly."
      : "Clean functional scale-and-stance cut showing the product resting naturally upright on the pure-white studio sweep so real-world resting posture, weight balance, and dimensional scale read clearly.";
  }
  return isFlux ? ensurePeriod(capitalizeFirst(sanitizeFluxProse(cut.framing))) : cut.framing;
}

function buildPromptForCut({
  product,
  construction,
  materials,
  colorway,
  multiColor,
  hasRefImages,
  cut,
  cutNumber,
  totalCuts,
  stagingSentence,
  isWhiteStaging,
  ratio,
  engine,
}) {
  const framingSentence = resolveFramingForCut(cut, { isWhiteStaging, isFlux: engine === "flux" });

  if (engine === "flux") {
    const fluxProduct = sanitizeFluxProse(product);
    const fluxConstruction = sanitizeFluxProse(construction).replace(/\.$/u, "");
    const fluxMaterials = materials ? sanitizeFluxProse(materials) : "";
    const fluxParts = [
      `A standalone single-cut commercial studio product photograph of ${fluxProduct}, framing cut ${cutNumber} of ${totalCuts} (${cut.role}) as one full-frame product image.`,
      hasRefImages
        ? `Exact reference product construction stays locked across the series${multiColor ? " with uniform structure across colorways" : ""}: ${fluxConstruction}, holding identical component count, silhouette, proportions, relative placement, seams, closures, and emblem state.`
        : `Product construction stays locked across the series: ${fluxConstruction}, holding consistent component count, silhouette, proportions, seams, closures, and emblem state.`,
    ];
    if (colorway) {
      fluxParts.push(
        `Rendered exclusively in the authorized ${colorway} colorway with uniform true-to-life pigment and surface tone across all matching components.`,
      );
    }
    if (fluxMaterials) {
      fluxParts.push(`Surface material finish and optical behavior show ${ensurePeriod(fluxMaterials)}`);
    }
    fluxParts.push(framingSentence);
    if (cut.isDetail) {
      const focusLead =
        cut.detailFocus && !cut.focusEmbedded
          ? `Highlighting ${sanitizeFluxProse(cut.detailFocus)} at clear buyer-inspection PDP scale,`
          : "At clear buyer-inspection PDP scale,";
      fluxParts.push(
        `${focusLead} material quality, seam alignment, and assembly accuracy read sharply from edge to edge in deep close-up focus.`,
      );
    }
    fluxParts.push(stagingSentence);
    fluxParts.push(
      "Crisp studio optical acuity, faithful color reproduction, smooth specular highlight rolloff, and clean unlettered, unbranded background surfaces.",
    );
    return fluxParts.join(" ").replace(/\s+/gu, " ").trim();
  }

  const parts = [];
  if (engine === "seedream") {
    parts.push(
      `A commercial catalog product studio photograph of ${product}, framed as one standalone single-cut image (cut ${cutNumber} of ${totalCuts}: ${cut.role}); do not compose a collage, multi-panel grid, split frame, or contact sheet.`,
    );
  } else {
    parts.push(
      `A commercial product studio photograph of ${product}, delivered as one standalone single-cut image (cut ${cutNumber} of ${totalCuts}: ${cut.role}); do not compose a collage, multi-panel grid, split frame, or contact sheet.`,
    );
  }

  if (hasRefImages) {
    parts.push(
      multiColor
        ? `Preserve exact reference product construction across the series excluding color: ${construction.replace(/\.$/u, "")}, keeping identical component count, silhouette, proportions, relative placement, seams, closures, and logo state.`
        : `Preserve exact reference product construction: ${construction.replace(/\.$/u, "")}, keeping identical component count, silhouette, proportions, relative placement, seams, closures, and logo state.`,
    );
  } else {
    parts.push(
      `Keep product construction locked across the series: ${construction.replace(/\.$/u, "")}, with consistent component count, silhouette, proportions, seams, closures, and logo state.`,
    );
  }

  if (colorway) {
    if (multiColor) {
      parts.push(
        `Render this cut strictly in the authorized ${colorway} colorway without mixing, inventing, or recoloring parts from other colorways.`,
      );
    } else {
      parts.push(
        hasRefImages
          ? `Lock colorway strictly to ${colorway}, ignoring any other colors that appear in the reference set.`
          : `Lock colorway strictly to ${colorway} with true-to-life pigment and finish.`,
      );
    }
  }

  const isGlossyFinish = GLOSSY_FINISH_RE.test(`${product} ${materials} ${colorway ?? ""}`);
  const seedreamFinishToken = isGlossyFinish ? "은은한 광택" : "哑光";

  if (materials) {
    parts.push(
      engine === "seedream"
        ? `Tactile material finish and studio light response reveal ${ensurePeriod(materials).replace(/\.$/u, "")} with true ${seedreamFinishToken} 질감.`
        : `Material finish and optical behavior: ${ensurePeriod(materials)}`,
    );
  }

  parts.push(framingSentence);

  if (cut.isDetail) {
    if (cut.detailFocus && !cut.focusEmbedded) {
      parts.push(
        `Show ${cut.detailFocus} at clear buyer-inspection PDP scale so material quality and assembly accuracy read sharply without shallow-focus blur obscuring key edges.`,
      );
    } else {
      parts.push(
        "At clear buyer-inspection PDP scale, material quality, joinery precision, and assembly accuracy read sharply across every edge without shallow-focus blur obscuring key details.",
      );
    }
  }

  const hasMmDimension = /\b\d{1,3}\s*mm\b/iu.test(`${product} ${construction} ${materials}`);
  const seedreamSpaceToken = hasMmDimension ? "clean catalog 余白" : "自然透视";
  parts.push(stagingSentence);
  parts.push(
    engine === "seedream"
      ? `Crisp commercial studio 선예도 micro-contrast, accurate 白平衡 color reproduction, controlled 高光 and clean 暗部 rolloff without 白飛び or 黒つぶれ across ${materials ? "edges and surfaces" : `honest ${seedreamFinishToken} 질감 surfaces`} with ${seedreamSpaceToken}, and no on-screen text, watermarks, badges, or measurement overlays.`
      : engine === "midjourney"
        ? "Crisp studio optical acuity, accurate color reproduction, and natural highlight rolloff."
        : "Crisp studio optical acuity, accurate color reproduction, natural highlight rolloff, and no on-screen text, watermarks, badges, or measurement overlays.",
  );

  let body = parts.join(" ").replace(/\s+/gu, " ").trim();
  if (engine === "midjourney") {
    const ar = ratio || "4:5";
    body = `${body} --ar ${ar} --raw --no collage, grid, contact sheet, text, watermark`;
  }
  return body;
}

export function buildMulticutSeries(options = {}) {
  const engine = String(options.engine ?? "gpt-image").trim().toLowerCase();
  if (!SUPPORTED_ENGINES.has(engine)) {
    throw new Error(`Unsupported engine "${engine}". Expected one of: ${[...SUPPORTED_ENGINES].join(", ")}.`);
  }
  const surface = String(options.surface ?? "s3").trim().toLowerCase();
  const seriesId = slugify(options.seriesId ?? options.product ?? "product-series");
  const product = String(options.product ?? "").trim();
  if (!product) throw new Error("options.product is required (for example, 'square black acetate eyeglasses').");
  const construction = String(options.construction ?? "").trim();
  if (!construction) {
    throw new Error("options.construction is required to lock component count, silhouette, seams, hardware, and logo placement across cuts.");
  }
  const materials = options.materials ? String(options.materials).trim() : "";
  const hasRefImages = options.hasRefImages !== false;
  const coverAllColors = Boolean(options.coverAllColors);

  const rawColors = Array.isArray(options.colorways)
    ? options.colorways
    : typeof options.colorways === "string" && options.colorways.trim()
      ? options.colorways.split(",").map((s) => s.trim()).filter(Boolean)
      : [];
  for (const c of rawColors) {
    if (HEX_COLOR_RE.test(c)) {
      throw new Error(`Colorway "${c}" contains a HEX code. Keep color names as human/authorized names without inventing HEX codes (product-multicut-consistency.md, surface-contracts.md §4.1).`);
    }
  }

  let cutSpecs = [];
  if (Array.isArray(options.cuts) && options.cuts.length > 0) {
    cutSpecs = options.cuts.map((c, i) => parseCutSpec(c, i));
  } else if (typeof options.cuts === "string" && options.cuts.trim()) {
    cutSpecs = options.cuts.split(",").map((s) => s.trim()).filter(Boolean).map((c, i) => parseCutSpec(c, i));
  } else {
    const targetCount = options.count ? Number(options.count) : Math.max(4, rawColors.length);
    if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 24) {
      throw new Error(`Invalid cut count "${options.count}". Expected an integer between 1 and 24.`);
    }
    for (let i = 0; i < targetCount; i += 1) {
      const role = DEFAULT_DELEGATED_ROLES[i % DEFAULT_DELEGATED_ROLES.length];
      cutSpecs.push(parseCutSpec(role, i));
    }
  }

  if (options.count !== undefined && Number(options.count) !== cutSpecs.length) {
    const requestedCount = Number(options.count);
    if (!Number.isInteger(requestedCount) || requestedCount < 1) {
      throw new Error(`Invalid options.count "${options.count}".`);
    }
    if (Array.isArray(options.cuts) || (typeof options.cuts === "string" && options.cuts.trim())) {
      throw new Error(`Cut count mismatch: supplied ${cutSpecs.length} cuts in cut plan, but requested --count ${requestedCount}.`);
    }
  }

  if (rawColors.length > cutSpecs.length) {
    throw new Error(
      `Colorway coverage conflict: requested output count (${cutSpecs.length}) is smaller than supplied authorized colorways (${rawColors.length}: ${rawColors.join(", ")}). Increase cut count or narrow colorways so no authorized colorway is silently dropped.`,
    );
  }

  const stagingMode = options.staging ?? "white";
  const isWhiteStaging = stagingMode === "white" && !options.background && !options.lighting;
  const multiColor = rawColors.length > 1;
  const rows = cutSpecs.map((cut, index) => {
    const cutNumber = index + 1;
    const colorway = rawColors.length > 0 ? rawColors[index % rawColors.length] : null;
    const isLightColorway = isWhiteStaging && LIGHT_COLORWAY_RE.test(`${colorway ?? ""} ${product}`);
    const stagingSentence = buildStagingSentence({
      staging: stagingMode,
      contactShadow: Boolean(options.contactShadow),
      background: options.background ?? "",
      lighting: options.lighting ?? "",
      cutRole: cut.role,
      isLightColorway,
      engine,
    });
    const id = `${seriesId}-cut-${String(cutNumber).padStart(2, "0")}-${slugify(cut.role)}${colorway ? `-${slugify(colorway)}` : ""}`;
    const prompt = buildPromptForCut({
      product,
      construction,
      materials,
      colorway,
      multiColor,
      hasRefImages,
      cut,
      cutNumber,
      totalCuts: cutSpecs.length,
      stagingSentence,
      isWhiteStaging,
      ratio: options.ratio ?? "4:5",
      engine,
    });
    return {
      id,
      cut_number: cutNumber,
      cut_role: cut.role,
      colorway,
      engine,
      surface,
      prompt,
      execution_handoff: {
        delivery_label: `cut ${String(cutNumber).padStart(2, "0")} · ${colorway ?? "default"} · ${cut.role}`,
        separate_image: true,
        qc_checks: [
          "silhouette_and_proportions_match_reference",
          "component_count_and_hardware_placement_locked",
          colorway ? `authorized_colorway_exact:${colorway}` : "material_color_consistent",
          cut.isDetail ? "pdp_detail_scale_readable" : "full_product_edges_uncropped",
        ],
        generation_status: "NOT_RUN",
      },
    };
  });

  const jsonl = formatMulticutJsonl(rows);
  const manifestValidation = checkManifest(jsonl, { engine, surface, profile: "native" });

  return {
    ok: manifestValidation.ok,
    series_id: seriesId,
    engine,
    surface,
    count: rows.length,
    authorized_colorways: rawColors,
    rows,
    jsonl,
    manifest_validation: manifestValidation,
  };
}

export function formatMulticutJsonl(rows) {
  return rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length ? "\n" : "");
}

export const USAGE = `Usage: node scripts/build_multicut_series.mjs --product "<item>" --construction "<locked details>" [options]

Builds a checkManifest-validated JSONL series of separate-image product cuts (product-multicut-consistency.md).

Options:
  --product <text>         Product name/category (required)
  --construction <text>    Fixed silhouette, component count, seams, hardware, and logo state (required)
  --materials <text>       Material & optical finish behavior across cuts
  --colorways <csv>        Comma-separated authorized colorways (no HEX codes)
  --cover-all-colors       Require output count >= number of authorized colorways
  --cuts <csv>             Comma-separated cut roles (front,three-quarter,detail,context,side,back,flat-lay or role:focus)
  --count <n>              Total cut count when using delegated cut plan
  --staging <mode>         white (default) | neutral-studio
  --contact-shadow         Allow faint contact shadow under base on white staging
  --background <text>      Custom background override
  --lighting <text>        Custom studio lighting override
  --engine <slug>          gpt-image (default) | seedream | nano-banana | flux | midjourney
  --surface <id>           s3 (default) | s2
  --ratio <W:H>            Aspect ratio for Midjourney --ar flag (default: 4:5)
  --no-ref                 Draft standalone series without reference-upload wording
  --series-id <slug>       Custom id prefix for JSONL rows
  --out <path>             Write JSONL manifest to file
  --json                   Print full JSON result object instead of JSONL rows
  --help, -h               Show this help`;

function parseArgs(argv) {
  const opts = {
    json: false,
    help: false,
    out: null,
    coverAllColors: false,
    contactShadow: false,
    hasRefImages: true,
  };
  const valueFlags = new Map([
    ["--product", "product"],
    ["--construction", "construction"],
    ["--materials", "materials"],
    ["--colorways", "colorways"],
    ["--cuts", "cuts"],
    ["--count", "count"],
    ["--staging", "staging"],
    ["--background", "background"],
    ["--lighting", "lighting"],
    ["--engine", "engine"],
    ["--surface", "surface"],
    ["--ratio", "ratio"],
    ["--series-id", "seriesId"],
    ["--out", "out"],
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--json") {
      opts.json = true;
    } else if (a === "--cover-all-colors") {
      opts.coverAllColors = true;
    } else if (a === "--contact-shadow") {
      opts.contactShadow = true;
    } else if (a === "--no-ref") {
      opts.hasRefImages = false;
    } else if (valueFlags.has(a)) {
      const val = argv[++i];
      if (val === undefined) throw new Error(`Missing value for ${a}`);
      opts[valueFlags.get(a)] = val;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (opts.count !== undefined) opts.count = Number(opts.count);
  return opts;
}

export async function runCli(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`error: ${err.message}\n${USAGE}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  try {
    const result = buildMulticutSeries(opts);
    if (opts.out) {
      const target = path.resolve(opts.out);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, opts.json ? `${JSON.stringify(result, null, 2)}\n` : result.jsonl, "utf8");
    }
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      process.stdout.write(result.jsonl);
    }
    return result.ok ? 0 : 1;
  } catch (err) {
    process.stderr.write(`error: ${err.message}\n`);
    return 1;
  }
}

const isMain = process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
if (isMain) {
  const code = await runCli();
  process.exit(code);
}
