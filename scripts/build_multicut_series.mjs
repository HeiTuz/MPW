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
    return {
      role,
      framing: ensurePeriod(framing),
      detailFocus: raw.detailFocus ? String(raw.detailFocus).trim() : null,
      isDetail: Boolean(raw.isDetail ?? preset?.isDetail ?? /detail|close-up|pdp/iu.test(role)),
    };
  }
  const text = String(raw ?? "").trim();
  if (!text) throw new Error(`Cut ${idx + 1} cannot be empty.`);
  const colonIdx = text.indexOf(":");
  if (colonIdx > 0) {
    const role = text.slice(0, colonIdx).trim();
    const custom = text.slice(colonIdx + 1).trim();
    const preset = CUT_PRESETS[role.toLowerCase()];
    const isDetail = Boolean(preset?.isDetail || /detail|close-up|pdp/iu.test(role));
    return {
      role,
      framing: preset && custom.length < 48
        ? ensurePeriod(`${preset.framing.replace(/\.$/u, "")}, specifically emphasizing ${custom}`)
        : ensurePeriod(custom),
      detailFocus: isDetail ? custom : null,
      isDetail,
    };
  }
  const preset = CUT_PRESETS[text.toLowerCase()];
  if (preset) {
    return { ...preset, detailFocus: null };
  }
  return {
    role: `cut-${idx + 1}`,
    framing: ensurePeriod(text),
    detailFocus: null,
    isDetail: /\b(?:detail|seam|hinge|hardware|weave|closure|stitch|bevel)\b/iu.test(text),
  };
}

function buildStagingSentence({ staging = "white", contactShadow = false, background = "", lighting = "" }) {
  if (background || lighting) {
    const bg = background ? ensurePeriod(background) : "Set against a clean neutral studio backdrop with zero extraneous props.";
    const lt = lighting ? ensurePeriod(lighting) : "Lit by controlled diffused studio softboxes for accurate color and material separation.";
    return `${bg} ${lt}`.trim();
  }
  if (staging === "neutral-studio") {
    return "Set on a clean matte neutral-gray studio sweep with no extra props, lit by a large diffused key softbox, subtle negative fill, and a narrow rim stripbox that reveals crisp edge geometry and true material reflectance.";
  }
  if (staging === "white") {
    const shadowClause = contactShadow
      ? "with only a faint natural contact shadow directly beneath the resting base"
      : "with a clean shadowless pure-white floor finish";
    return `Set against a seamless pure-white background without props, gradient, or environmental depth, lit by soft even frontal studio light ${shadowClause}.`;
  }
  throw new Error(`Unsupported staging "${staging}". Expected "white" or "neutral-studio" (or pass custom background/lighting).`);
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
  ratio,
  engine,
}) {
  const parts = [];
  parts.push(
    `A commercial product studio photograph of ${product}, delivered as one standalone single-cut image (cut ${cutNumber} of ${totalCuts}: ${cut.role}); do not compose a collage, multi-panel grid, split frame, or contact sheet.`,
  );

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

  if (materials) {
    parts.push(`Material finish and optical behavior: ${ensurePeriod(materials)}`);
  }

  parts.push(cut.framing);

  if (cut.isDetail) {
    const focusClause = cut.detailFocus
      ? `Show ${cut.detailFocus} at clear buyer-inspection PDP scale`
      : "Show buyer-relevant construction joints, seams, hardware, edge finish, and surface grain at clear PDP inspection scale";
    parts.push(`${focusClause} so material quality and assembly accuracy read sharply without shallow-focus blur obscuring key edges.`);
  }

  parts.push(stagingSentence);
  parts.push("Crisp studio optical acuity, accurate color reproduction, natural highlight rolloff, and no on-screen text, watermarks, badges, or measurement overlays.");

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

  if (coverAllColors && rawColors.length > cutSpecs.length) {
    throw new Error(
      `Colorway coverage conflict: requested output count (${cutSpecs.length}) is smaller than required verified colorways (${rawColors.length}: ${rawColors.join(", ")}). Resolve count vs colorway coverage before execution.`,
    );
  }

  const stagingSentence = buildStagingSentence({
    staging: options.staging ?? "white",
    contactShadow: Boolean(options.contactShadow),
    background: options.background ?? "",
    lighting: options.lighting ?? "",
  });

  const multiColor = rawColors.length > 1;
  const rows = cutSpecs.map((cut, index) => {
    const cutNumber = index + 1;
    const colorway = rawColors.length > 0 ? rawColors[index % rawColors.length] : null;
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
