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

/**
 * Parses a public GitHub URL (commit, pull request, or repository) and fetches
 * real verifiable code diff & commit metadata directly from the GitHub REST API.
 */
export function parseGitHubUrl(urlStr) {
  const trimmed = String(urlStr || '').trim();
  const commitMatch = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/commit\/([0-9a-f]{7,40})/i);
  if (commitMatch) {
    return { kind: 'commit', owner: commitMatch[1], repo: commitMatch[2].replace(/\.git$/, ''), ref: commitMatch[3] };
  }
  const prMatch = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i);
  if (prMatch) {
    return { kind: 'pull', owner: prMatch[1], repo: prMatch[2].replace(/\.git$/, ''), number: prMatch[3] };
  }
  const repoMatch = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/?#]+)/i);
  if (repoMatch) {
    return { kind: 'repo', owner: repoMatch[1], repo: repoMatch[2].replace(/\.git$/, '') };
  }
  return null;
}

export async function inspectGitHubEvidence(evidenceUrl) {
  const parsed = parseGitHubUrl(evidenceUrl);
  if (!parsed) return null;

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'OrbitEscrow-Verifier/3.0'
  };

  try {
    if (parsed.kind === 'commit') {
      const res = await fetch(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits/${parsed.ref}`,
        { headers }
      );
      if (!res.ok) return null;
      const data = await res.json();
      const files = (data.files || []).map((f) => f.filename);
      return {
        verified: true,
        kind: 'commit',
        repo: `${parsed.owner}/${parsed.repo}`,
        sha: data.sha,
        author: data.commit?.author?.name || data.author?.login || 'unknown',
        message: String(data.commit?.message || '').split('\n')[0].slice(0, 140),
        filesChanged: files.length,
        additions: Number(data.stats?.additions || 0),
        deletions: Number(data.stats?.deletions || 0),
        hasTests: files.some((f) => /test|spec/i.test(f)),
        sampleFiles: files.slice(0, 6),
        htmlUrl: data.html_url || evidenceUrl
      };
    }

    if (parsed.kind === 'pull') {
      const [prRes, filesRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}`, { headers }),
        fetch(`https://api.github.com/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}/files?per_page=30`, { headers })
      ]);
      if (!prRes.ok) return null;
      const pr = await prRes.json();
      const filesJson = filesRes.ok ? await filesRes.json() : [];
      const files = Array.isArray(filesJson) ? filesJson.map((f) => f.filename) : [];
      return {
        verified: true,
        kind: 'pull',
        repo: `${parsed.owner}/${parsed.repo}`,
        sha: pr.head?.sha || null,
        author: pr.user?.login || 'unknown',
        message: String(pr.title || '').slice(0, 140),
        filesChanged: Number(pr.changed_files || files.length),
        additions: Number(pr.additions || 0),
        deletions: Number(pr.deletions || 0),
        hasTests: files.some((f) => /test|spec/i.test(f)),
        sampleFiles: files.slice(0, 6),
        htmlUrl: pr.html_url || evidenceUrl
      };
    }

    if (parsed.kind === 'repo') {
      const res = await fetch(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits?per_page=1`,
        { headers }
      );
      if (!res.ok) return null;
      const list = await res.json();
      const latest = Array.isArray(list) ? list[0] : null;
      if (!latest?.sha) return null;
      return await inspectGitHubEvidence(
        `https://github.com/${parsed.owner}/${parsed.repo}/commit/${latest.sha}`
      );
    }
  } catch {
    return null;
  }
  return null;
}

function extractKeywords(text) {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

export function verifyDeterministic({
  milestoneTitle,
  requirements,
  deliverable,
  evidenceUrl,
  githubEvidence = null
}) {
  const reqText = `${milestoneTitle || ''} ${requirements || ''}`.trim();
  const gitCorpus = githubEvidence
    ? `${githubEvidence.message} ${(githubEvidence.sampleFiles || []).join(' ')}`
    : '';
  const subText = `${deliverable || ''} ${evidenceUrl || ''} ${gitCorpus}`.trim();
  const reqKeywords = extractKeywords(reqText);
  const subLower = subText.toLowerCase();

  const matched = reqKeywords.filter((kw) => subLower.includes(kw));
  const coverageRatio = reqKeywords.length > 0 ? matched.length / reqKeywords.length : 1;

  const hasSufficientLength = (deliverable || '').trim().length >= 35;
  const hasEvidence =
    Boolean(githubEvidence?.verified) ||
    Boolean(evidenceUrl && /^https?:\/\/.+/i.test(evidenceUrl.trim())) ||
    /https?:\/\/\S+|commit\s+[0-9a-f]{7,}|0x[0-9a-f]{8,}|```/i.test(subText);
  const hasPlaceholder = PLACEHOLDER_PATTERNS.some((rx) => rx.test(subText));

  let score = 0;
  score += Math.round(coverageRatio * 48);
  if (hasSufficientLength) score += 17;
  if (hasEvidence) score += 20;
  if (githubEvidence?.verified) {
    score += 10;
    if (githubEvidence.hasTests) score += 5;
  }
  if (hasPlaceholder) score = Math.max(0, score - 45);
  score = Math.min(100, score);

  const checklist = [
    {
      criterion: 'Requirement coverage',
      passed: coverageRatio >= 0.35,
      detail: `${matched.length}/${reqKeywords.length || 1} acceptance terms matched (${Math.round(coverageRatio * 100)}%)`
    },
    {
      criterion: 'Substantive deliverable summary',
      passed: hasSufficientLength,
      detail: `${(deliverable || '').trim().length} characters provided`
    },
    {
      criterion: githubEvidence?.verified ? 'Live GitHub code diff verified' : 'Verifiable proof URL',
      passed: hasEvidence,
      detail: githubEvidence?.verified
        ? `Commit ${githubEvidence.sha.slice(0, 7)} (+${githubEvidence.additions}/-${githubEvidence.deletions}, ${githubEvidence.filesChanged} files${githubEvidence.hasTests ? ', tests detected' : ''})`
        : hasEvidence
          ? 'Contains verifiable URL or code proof'
          : 'Missing verifiable link/artifact'
    },
    {
      criterion: 'No placeholder / stub text',
      passed: !hasPlaceholder,
      detail: hasPlaceholder ? 'Detected placeholder/TODO language' : 'Clean submission'
    }
  ];

  const approved = score >= 65 && !hasPlaceholder && hasSufficientLength;
  const summary = approved
    ? githubEvidence?.verified
      ? `Verified GitHub ${githubEvidence.kind} ${githubEvidence.sha.slice(0, 7)} (${githubEvidence.filesChanged} files, +${githubEvidence.additions}/-${githubEvidence.deletions}) with score ${score}/100. Oracle authorized to co-sign 2-of-3 settlement.`
      : `Passed deterministic audit (${score}/100) with ${matched.length} requirement matches and verifiable proof. Oracle authorized to co-sign 2-of-3 settlement.`
    : `Did not meet release threshold (${score}/100; minimum 65 required). Oracle refuses to co-sign; funds remain locked in 2-of-3 Vault.`;

  return { approved, score, mode: githubEvidence?.verified ? 'github-rubric' : 'deterministic', summary, checklist };
}

export async function verifyDeliverable({
  escrowId,
  milestoneTitle,
  requirements,
  deliverable,
  evidenceUrl,
  geminiApiKey,
  skipGitHubFetch = false
}) {
  const apiKey = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  const timestamp = new Date().toISOString();
  const githubEvidence = skipGitHubFetch ? null : await inspectGitHubEvidence(evidenceUrl);
  let result = null;

  if (apiKey) {
    try {
      const prompt = [
        'You are an impartial 2-of-3 Stellar Multi-Sig Escrow Verifier Oracle auditing software and AI agent deliverables.',
        'Evaluate whether the submitted deliverable and live GitHub diff satisfy the milestone acceptance criteria.',
        'Return strict JSON with keys: approved (boolean), score (integer 0-100), summary (string <= 220 chars), checklist (array of {criterion, passed, detail}).',
        `Milestone Title: ${milestoneTitle}`,
        `Requirements: ${requirements}`,
        `Deliverable Description: ${deliverable}`,
        `Evidence URL: ${evidenceUrl || 'none'}`,
        githubEvidence
          ? `Live GitHub Artifact: repo=${githubEvidence.repo}, sha=${githubEvidence.sha}, files=${githubEvidence.filesChanged}, additions=${githubEvidence.additions}, deletions=${githubEvidence.deletions}, hasTests=${githubEvidence.hasTests}, message=${githubEvidence.message}, sampleFiles=${githubEvidence.sampleFiles.join(', ')}`
          : 'Live GitHub Artifact: none'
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
              mode: githubEvidence?.verified ? 'gemini+github' : 'gemini',
              summary: String(parsed.summary || '').slice(0, 260),
              checklist: Array.isArray(parsed.checklist) ? parsed.checklist.slice(0, 6) : []
            };
          }
        }
      }
    } catch {
      // Deterministic fallback ensures reproducible verification without external API keys
    }
  }

  if (!result) {
    result = verifyDeterministic({
      milestoneTitle,
      requirements,
      deliverable,
      evidenceUrl,
      githubEvidence
    });
  }

  const receiptHash = computeReceiptHash({
    escrowId: escrowId || 'preview',
    milestoneTitle,
    requirements,
    deliverable,
    evidenceUrl: evidenceUrl || '',
    gitCommitSha: githubEvidence?.sha || '',
    approved: result.approved,
    score: result.score,
    mode: result.mode,
    timestamp
  });

  return {
    ...result,
    githubEvidence,
    gitCommitSha: githubEvidence?.sha || null,
    receiptHash,
    timestamp
  };
}
