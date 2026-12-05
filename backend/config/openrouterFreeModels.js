/**
 * Single source of truth for SHRAWELLO's 100% Free OpenRouter AI model catalog.
 * Strict policy: ONLY `:free` models and `openrouter/free` are permitted.
 * Paid models and direct paid API fallbacks are disabled by design.
 */

export const DEFAULT_FREE_MODEL = 'google/gemma-4-26b-a4b-it:free';
export const AUTO_ROUTER_FREE_MODEL = 'openrouter/free';

export const OPENROUTER_FREE_MODELS = [
    {
        id: 'google/gemma-4-26b-a4b-it:free',
        name: 'Google Gemma 4 26B A4B',
        provider: 'Google DeepMind',
        badge: 'Benchmarked Default',
        speed: 'Fast MoE',
        description: 'Primary free structured-JSON & multimodal MoE model for itinerary extraction, validation, and polished travel copy.',
        supportsVision: true,
        contextLength: 262144,
        recommended: true,
        recommendedFor: ['extraction', 'validation', 'copy', 'vision'],
    },
    {
        id: 'google/gemma-4-31b-it:free',
        name: 'Google Gemma 4 31B',
        provider: 'Google DeepMind',
        badge: 'High Detail + Vision',
        speed: 'Balanced',
        description: 'Dense 31B multimodal model for rich sightseeing descriptions, cultural context, and image/PDF analysis.',
        supportsVision: true,
        contextLength: 262144,
        recommended: true,
        recommendedFor: ['copy', 'vision', 'extraction'],
    },
    {
        id: 'openrouter/free',
        name: 'OpenRouter Auto-Free Router',
        provider: 'OpenRouter',
        badge: 'Auto Free Pool',
        speed: 'Adaptive',
        description: 'Dynamically routes across healthy live free OpenRouter endpoints for zero-downtime failover.',
        supportsVision: true,
        contextLength: 200000,
        recommended: true,
        recommendedFor: ['failover', 'general'],
    },
    {
        id: 'nvidia/nemotron-3.5-super-vl:free',
        name: 'NVIDIA Nemotron 3.5 Super VL',
        provider: 'NVIDIA',
        badge: '1M Ctx + Vision',
        speed: 'Fast Vision',
        description: 'Huge 1M context vision model tailored for scanned multi-page PDF quotes and WhatsApp screenshots.',
        supportsVision: true,
        contextLength: 1000000,
        recommended: true,
        recommendedFor: ['vision', 'ocr', 'long_pdf'],
    },
    {
        id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
        name: 'NVIDIA Nemotron 3 Ultra 550B',
        provider: 'NVIDIA',
        badge: 'Deep Reasoning (1M)',
        speed: 'Thorough',
        description: 'Flagship free reasoning model (text-only) for chaotic Excel rate tables and complex multi-city reconstruction.',
        supportsVision: false,
        contextLength: 1000000,
        recommended: false,
        recommendedFor: ['reconstruction', 'pricing', 'validation'],
    },
    {
        id: 'nvidia/nemotron-3.5-lightning:free',
        name: 'NVIDIA Nemotron 3.5 Lightning',
        provider: 'NVIDIA',
        badge: 'Ultra-Fast 1M',
        speed: 'Sub-Second',
        description: 'High-speed 1M-context free text model for instant itinerary cleanup, FAQs, and JSON structuring.',
        supportsVision: false,
        contextLength: 1000000,
        recommended: false,
        recommendedFor: ['fast_text', 'faqs', 'cleanup'],
    },
    {
        id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
        name: 'NVIDIA Nemotron Nano Omni 30B',
        provider: 'NVIDIA',
        badge: 'Compact Multimodal',
        speed: 'Very Fast',
        description: 'Compact reasoning + image model suited for rapid cross-checks and quick proposal extraction.',
        supportsVision: true,
        contextLength: 256000,
        recommended: false,
        recommendedFor: ['vision', 'validation'],
    },
    {
        id: 'recursive/flint-v1.1:free',
        name: 'Recursive Flint v1.1',
        provider: 'Recursive',
        badge: 'Strict JSON',
        speed: 'Fast',
        description: 'Agentic text model tuned for clean structured JSON output and field extraction.',
        supportsVision: false,
        contextLength: 262144,
        recommended: false,
        recommendedFor: ['json', 'extraction'],
    },
    {
        id: 'baidu/ernie-5.5-flash-preview:free',
        name: 'Baidu ERNIE 5.5 Flash',
        provider: 'Baidu',
        badge: '1M Fast Text',
        speed: 'Fast',
        description: 'Long-context free text model useful as a secondary text fallback.',
        supportsVision: false,
        contextLength: 1000000,
        recommended: false,
        recommendedFor: ['fast_text'],
    },
    {
        id: 'particle-ai/particle-1:free',
        name: 'Particle 1 Multimodal',
        provider: 'Particle',
        badge: '1M Ctx + Vision',
        speed: 'Fast',
        description: 'Long-context free multimodal model (1M context) on an independent upstream provider for strong 429 diversity.',
        supportsVision: true,
        contextLength: 1048576,
        recommended: false,
        recommendedFor: ['vision', 'failover'],
    },
    {
        id: 'scaledown/toolcall:free',
        name: 'Scaledown Toolcall',
        provider: 'Scaledown',
        badge: 'Structured Fallback',
        speed: 'Fast',
        description: 'Structured-output free fallback model with 1M context window.',
        supportsVision: false,
        contextLength: 1000000,
        recommended: false,
        recommendedFor: ['json'],
    },
];

// Provider-diversified Vision cascade (avoids back-to-back Google calls when upstream rate-limits :free)
export const VISION_FREE_MODEL_ORDER = [
    'google/gemma-4-26b-a4b-it:free',
    'nvidia/nemotron-3.5-super-vl:free',
    'openrouter/free',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    'particle-ai/particle-1:free',
    'google/gemma-4-31b-it:free',
];

// Provider-diversified Text cascade (NVIDIA -> OpenRouter Free -> Gemma -> Ultra -> Flint -> ERNIE -> Scaledown)
export const TEXT_FREE_MODEL_ORDER = [
    'google/gemma-4-26b-a4b-it:free',
    'nvidia/nemotron-3.5-lightning:free',
    'openrouter/free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'recursive/flint-v1.1:free',
    'baidu/ernie-5.5-flash-preview:free',
    'google/gemma-4-31b-it:free',
    'scaledown/toolcall:free',
];

export const BENCHMARK_DEFAULT_MODELS = [
    'google/gemma-4-26b-a4b-it:free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3.5-lightning:free',
    'openrouter/free',
];

/** Returns true ONLY for confirmed free OpenRouter model identifiers (`:free` or `openrouter/free`). */
export function isExplicitFreeModelId(modelId) {
    const clean = String(modelId || '').trim().toLowerCase();
    return clean === 'openrouter/free' || clean.endsWith(':free');
}

/** Returns true if input is `'auto'`/empty OR a strictly free OpenRouter model ID. */
export function isAllowedFreeModelInput(modelId) {
    const clean = String(modelId || '').trim().toLowerCase();
    return !clean || clean === 'auto' || isExplicitFreeModelId(clean);
}

/** Coerces legacy/invalid/paid model strings to a guaranteed free model ID. */
export function sanitizeFreeModelId(modelId, fallback = DEFAULT_FREE_MODEL) {
    const clean = String(modelId || '').trim();
    if (!clean || clean.toLowerCase() === 'auto') return fallback;
    if (isExplicitFreeModelId(clean)) return clean;
    return fallback;
}

/** Checks whether a free model supports image inputs cleanly. */
export function isVisionCapableFreeModel(modelId) {
    const clean = String(modelId || '').trim().toLowerCase();
    if (!clean || clean === 'auto' || clean === 'openrouter/free') return true;
    const entry = OPENROUTER_FREE_MODELS.find(m => m.id.toLowerCase() === clean);
    if (entry) return Boolean(entry.supportsVision);
    return /gemma-4|super-vl|nano-omni|vision|vl\b|particle-1/i.test(clean);
}
