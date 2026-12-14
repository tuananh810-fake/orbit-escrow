import crypto from 'node:crypto';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'will',
  'must', 'should', 'have', 'been', 'are', 'was', 'were', 'can', 'not', 'but',
  'all', 'any', 'one', 'two', 'use', 'using', 'via', 'per', 'add', 'new'
]);

const PLACEHOLDER_PATTERNS = [
  /\blorem ipsum\b/i,
  /\btodo\b/i,
  /\bplaceholder\b/i,
  /\bcoming soon\b/i,
  /\btest only\b/i
];

export function computeReceiptHash(payload) {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function estimateFeeSavings(amountUsd) {
  const amount = Math.max(0, Number(amountUsd) || 0);
  const upworkFee = Number((amount * 0.1).toFixed(2));
  const swiftWireFee = amount > 0 ? 30 : 0;
  const legacyTotalFee = Number((upworkFee + swiftWireFee).toFixed(2));
  const stellarFeeUsd = 0.00004;
  const netSavedUsd = Number(Math.max(0, legacyTotalFee - stellarFeeUsd).toFixed(2));
  return {
    amountUsd: amount,
    legacyPlatformAndSwiftFeeUsd: legacyTotalFee,
    stellarProtocolFeeUsd: stellarFeeUsd,
    netSavedUsd,
    settlementTime: '~5 seconds (vs. 3–5 business days SWIFT)'
  };
}

function extractKeywords(text) {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

export function verifyDeterministic({ milestoneTitle, requirements, deliverable, evidenceUrl }) {
  const reqText = `${milestoneTitle || ''} ${requirements || ''}`.trim();
  const subText = `${deliverable || ''} ${evidenceUrl || ''}`.trim();
  const reqKeywords = extractKeywords(reqText);
  const subLower = subText.toLowerCase();

  const matched = reqKeywords.filter((kw) => subLower.includes(kw));
  const coverageRatio = reqKeywords.length > 0 ? matched.length / reqKeywords.length : 1;

  const hasSufficientLength = (deliverable || '').trim().length >= 35;
  const hasEvidence =
    Boolean(evidenceUrl && /^https?:\/\/.+/i.test(evidenceUrl.trim())) ||
    /https?:\/\/\S+|commit\s+[0-9a-f]{7,}|0x[0-9a-f]{8,}|```/i.test(subText);
  const hasPlaceholder = PLACEHOLDER_PATTERNS.some((rx) => rx.test(subText));

  let score = 0;
  score += Math.round(coverageRatio * 55);
  if (hasSufficientLength) score += 20;
  if (hasEvidence) score += 25;
  if (hasPlaceholder) score = Math.max(0, score - 40);
  score = Math.min(100, score);

  const checklist = [
    {
      criterion: 'Requirement keyword coverage',
      passed: coverageRatio >= 0.35,
      detail: `${matched.length}/${reqKeywords.length || 1} key terms matched (${Math.round(coverageRatio * 100)}%)`
    },
    {
      criterion: 'Substantive deliverable description',
      passed: hasSufficientLength,
      detail: `${(deliverable || '').trim().length} characters provided (min 35)`
    },
    {
      criterion: 'Verifiable artifact or proof link',
      passed: hasEvidence,
      detail: hasEvidence ? 'Contains URL, commit hash, or code evidence' : 'Missing verifiable link/artifact'
    },
    {
      criterion: 'No placeholder / stub text',
      passed: !hasPlaceholder,
      detail: hasPlaceholder ? 'Detected placeholder/TODO language' : 'Clean submission'
    }
  ];

  const approved = score >= 65 && !hasPlaceholder && hasSufficientLength;
  const summary = approved
    ? `Deliverable passed deterministic audit (${score}/100) with ${matched.length} requirement matches and verifiable proof. AI Verifier Oracle authorized to co-sign 2-of-3 settlement.`
    : `Deliverable did not meet release threshold (${score}/100; minimum 65 required). Verifier refuses to co-sign; funds remain cryptographically locked in 2-of-3 Vault.`;

  return { approved, score, mode: 'deterministic', summary, checklist };
}

export async function verifyDeliverable({
  escrowId,
  milestoneTitle,
  requirements,
  deliverable,
  evidenceUrl,
  geminiApiKey
}) {
  const apiKey = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  const timestamp = new Date().toISOString();
  let result = null;

  if (apiKey) {
    try {
      const prompt = [
        'You are an impartial 2-of-3 Stellar Multi-Sig Escrow Verifier Oracle auditing software and AI agent deliverables.',
        'Evaluate whether the submitted deliverable satisfies the milestone acceptance criteria.',
        'Return strict JSON with keys: approved (boolean), score (integer 0-100), summary (string <= 220 chars), checklist (array of {criterion, passed, detail}).',
        `Milestone Title: ${milestoneTitle}`,
        `Requirements: ${requirements}`,
        `Deliverable Description: ${deliverable}`,
        `Evidence URL: ${evidenceUrl || 'none'}`
      ].join('\n');

      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1
          }
        })
      });

      if (res.ok) {
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (rawText) {
          const parsed = JSON.parse(rawText);
          if (typeof parsed.approved === 'boolean' && typeof parsed.score === 'number') {
            result = {
              approved: parsed.approved && parsed.score >= 65,
              score: Math.max(0, Math.min(100, Math.round(parsed.score))),
              mode: 'gemini',
              summary: String(parsed.summary || '').slice(0, 260),
              checklist: Array.isArray(parsed.checklist) ? parsed.checklist.slice(0, 6) : []
            };
          }
        }
      }
    } catch {
      // Deterministic fallback ensures 100% reproducible judging without external API dependencies
    }
  }

  if (!result) {
    result = verifyDeterministic({ milestoneTitle, requirements, deliverable, evidenceUrl });
  }

  const receiptHash = computeReceiptHash({
    escrowId: escrowId || 'preview',
    milestoneTitle,
    requirements,
    deliverable,
    evidenceUrl: evidenceUrl || '',
    approved: result.approved,
    score: result.score,
    mode: result.mode,
    timestamp
  });

  return {
    ...result,
    receiptHash,
    timestamp
  };
}
