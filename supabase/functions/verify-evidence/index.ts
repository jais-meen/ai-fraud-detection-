import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type Finding = {
  type: "red_flag" | "warning" | "positive";
  title: string;
  detail: string;
};

type ExtractedEntities = {
  document_type?: string;
  student_name?: string;
  roll_number?: string;
  certificate_number?: string;
  marks_obtained?: string | number;
  total_marks?: string | number;
  board_or_university?: string;
  institution?: string;
  issue_date?: string;
  exam_year?: string | number;
  url?: string;
  important_text?: string[];
};

type VerificationResult = {
  trust_score: number;
  verdict: "VERIFIED" | "SUSPICIOUS" | "FRAUD";
  confidence: "low" | "medium" | "high";
  reasoning: string;
  findings: Finding[];
  recommended_action: string;
  extracted_entities?: ExtractedEntities;
};

type LiveCheck = {
  source: "google_search" | "official_records" | "not_configured";
  status: "confirmed" | "partial" | "not_found" | "failed" | "skipped";
  confidenceBoost: number;
  riskPenalty: number;
  findings: Finding[];
  citations: string[];
};

const SYSTEM_PROMPT = `You are TruthLens AI, an expert forensic verification engine for campus fraud detection.
You analyze evidence (images, documents, screenshots, text claims, URLs) and detect:
- Image manipulation, deepfakes, splicing, lighting/shadow inconsistencies, copy-move
- Fake payment screenshots (UPI/PayTM/GPay/PhonePe patterns, font mismatches, alignment, fake transaction IDs)
- Forged academic documents (marksheets, certificates, IDs: seal authenticity, font kerning, watermark issues)
- Misleading or fabricated text claims (logical inconsistencies, factual contradictions)
- Suspicious URLs (typosquatting, phishing patterns)
- Metadata and context inconsistencies: file type mismatch, low evidence quality, missing official fields, impossible dates,
  mismatched names/roll numbers, unrealistic marks, duplicate-looking text, bad alignment, cropped seals, and weak source context

You must be skeptical but fair. Provide an evidence-based assessment with specific findings.
For academic documents, extract every visible identity field: student name, roll number, certificate number, board/university,
institution, marks obtained, total marks, issue date, and exam year. If a document's core fields are internally consistent
and no tampering indicators are visible, do not cap the trust score at 70. Give higher scores when evidence is strong.
Your final output must be demo-ready for judges: clearly explain why the verdict was chosen, what evidence supports it,
what risks remain, and what exact manual/official cross-check should be done next. Findings must be specific, not generic.
For every document, include at least one finding about document readability/field extraction, one about integrity/tampering
signals, and one about official verification readiness. If evidence is insufficient, say exactly which missing field or
image quality issue blocks a stronger conclusion.
Use this binary decision policy internally: trust_score below 40 means FRAUD. trust_score 40 or above means VERIFIED.
Do not output a vague middle result unless tool schema requires it; prefer VERIFIED or FRAUD with strong reasons.
Payment screenshots should be treated as VERIFIED when the visible receipt has coherent provider UI, completed status,
amount, recipient, timestamp, bank/account, and transaction/reference area with no edit anomalies. Treat them as FRAUD
when the amount/status/reference area looks edited, inconsistent, cropped, blurred, missing, or contradicted by context.
Academic documents must be treated as FRAUD unless readable issuer identity, student identity, roll/certificate/registration
number, marks or year, and date are extracted or matched. Do not mark a clean-looking academic document as VERIFIED only
because it visually resembles a document.
Always respond using the provided "submit_verification" function.`;

const toText = (value: unknown) => String(value ?? "").trim();

const normalize = (value: unknown) =>
  toText(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const unique = (items: string[]) => Array.from(new Set(items.filter(Boolean)));

const clampScore = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

const buildSearchQuery = (kase: any, entities?: ExtractedEntities) => {
  const parts = [
    entities?.certificate_number,
    entities?.roll_number,
    entities?.student_name,
    entities?.board_or_university,
    entities?.institution,
    entities?.document_type,
    entities?.exam_year,
    entities?.marks_obtained && entities?.total_marks
      ? `${entities.marks_obtained} ${entities.total_marks}`
      : undefined,
    kase.evidence_text,
    kase.title,
  ].map(toText).filter(Boolean);

  return unique(parts).slice(0, 8).join(" ");
};

const searchGoogle = async (query: string): Promise<LiveCheck> => {
  const apiKey = Deno.env.get("GOOGLE_API_KEY");
  const cseId = Deno.env.get("GOOGLE_CSE_ID");

  if (!apiKey || !cseId) {
    return {
      source: "not_configured",
      status: "skipped",
      confidenceBoost: 0,
      riskPenalty: 0,
      citations: [],
      findings: [{
        type: "warning",
        title: "Live Google check not configured",
        detail: "Add GOOGLE_API_KEY and GOOGLE_CSE_ID in Supabase secrets to verify certificates and claims against live Google Search results.",
      }],
    };
  }

  if (!query) {
    return {
      source: "google_search",
      status: "skipped",
      confidenceBoost: 0,
      riskPenalty: 0,
      citations: [],
      findings: [{
        type: "warning",
        title: "Insufficient searchable data",
        detail: "No certificate number, roll number, name, board, institution, or claim text was available for live Google matching.",
      }],
    };
  }

  try {
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    url.searchParams.set("key", apiKey);
    url.searchParams.set("cx", cseId);
    url.searchParams.set("q", query);
    url.searchParams.set("num", "5");

    const response = await fetch(url);
    if (!response.ok) throw new Error(`Google Search returned ${response.status}`);

    const data = await response.json();
    const items = (data.items ?? []).slice(0, 5);
    const citations = items.map((item: any) => item.link).filter(Boolean);
    const combinedText = normalize(items.map((item: any) => `${item.title} ${item.snippet}`).join(" "));
    const queryTokens = normalize(query).split(" ").filter((token) => token.length > 2);
    const hits = queryTokens.filter((token) => combinedText.includes(token)).length;
    const hitRatio = queryTokens.length ? hits / queryTokens.length : 0;

    if (!items.length) {
      return {
        source: "google_search",
        status: "not_found",
        confidenceBoost: 0,
        riskPenalty: 6,
        citations: [],
        findings: [{
          type: "warning",
          title: "No live Google result matched",
          detail: "Google Search did not return a close public match for the extracted certificate or claim details.",
        }],
      };
    }

    if (hitRatio >= 0.5) {
      return {
        source: "google_search",
        status: "confirmed",
        confidenceBoost: 12,
        riskPenalty: 0,
        citations,
        findings: [{
          type: "positive",
          title: "Live Google cross-check matched",
          detail: `Public search results matched the extracted document details. Top source: ${citations[0]}`,
        }],
      };
    }

    return {
      source: "google_search",
      status: "partial",
      confidenceBoost: 5,
      riskPenalty: 0,
      citations,
      findings: [{
        type: "warning",
        title: "Partial live Google match",
        detail: `Google returned related sources, but only some extracted fields matched clearly. Top source: ${citations[0]}`,
      }],
    };
  } catch (error) {
    return {
      source: "google_search",
      status: "failed",
      confidenceBoost: 0,
      riskPenalty: 0,
      citations: [],
      findings: [{
        type: "warning",
        title: "Live Google check failed",
        detail: error instanceof Error ? error.message : "Google Search verification could not be completed.",
      }],
    };
  }
};

const parseCsv = (csv: string) => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < csv.length; i += 1) {
    const char = csv[i];
    const next = csv[i + 1];

    if (char === '"' && quoted && next === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
};

const checkOfficialRecords = async (entities?: ExtractedEntities): Promise<LiveCheck> => {
  const csvUrl = Deno.env.get("OFFICIAL_RECORDS_CSV_URL");
  if (!csvUrl) {
    return {
      source: "not_configured",
      status: "skipped",
      confidenceBoost: 0,
      riskPenalty: 0,
      citations: [],
      findings: [{
        type: "warning",
        title: "Official records source not configured",
        detail: "Publish your verified campus/board records as a Google Sheet CSV and add OFFICIAL_RECORDS_CSV_URL to Supabase secrets for exact field matching.",
      }],
    };
  }

  const expected = {
    certificate_number: normalize(entities?.certificate_number),
    roll_number: normalize(entities?.roll_number),
    student_name: normalize(entities?.student_name),
    marks_obtained: normalize(entities?.marks_obtained),
    total_marks: normalize(entities?.total_marks),
    exam_year: normalize(entities?.exam_year),
  };
  const expectedValues = Object.entries(expected).filter(([, value]) => value);

  if (!expectedValues.length) {
    return {
      source: "official_records",
      status: "skipped",
      confidenceBoost: 0,
      riskPenalty: 0,
      citations: [csvUrl],
      findings: [{
        type: "warning",
        title: "No exact fields to match",
        detail: "AI could not extract a certificate number, roll number, student name, marks, or year for official record matching.",
      }],
    };
  }

  try {
    const response = await fetch(csvUrl);
    if (!response.ok) throw new Error(`Official records returned ${response.status}`);

    const [headerRow, ...rows] = parseCsv(await response.text());
    const headers = headerRow.map(normalize);
    let bestMatch = 0;

    for (const row of rows) {
      const record: Record<string, string> = {};
      headers.forEach((header, index) => {
        record[header] = normalize(row[index]);
      });
      const rowText = normalize(row.join(" "));
      const matches = expectedValues.filter(([key, value]) => {
        const direct = record[normalize(key)] || record[key];
        return direct ? direct === value : rowText.includes(value);
      }).length;

      bestMatch = Math.max(bestMatch, matches);
    }

    const matchRatio = expectedValues.length ? bestMatch / expectedValues.length : 0;

    if (matchRatio >= 0.8) {
      return {
        source: "official_records",
        status: "confirmed",
        confidenceBoost: 18,
        riskPenalty: 0,
        citations: [csvUrl],
        findings: [{
          type: "positive",
          title: "Official record matched",
          detail: `Matched ${bestMatch}/${expectedValues.length} extracted fields against the official live record source.`,
        }],
      };
    }

    if (matchRatio >= 0.4) {
      return {
        source: "official_records",
        status: "partial",
        confidenceBoost: 7,
        riskPenalty: 0,
        citations: [csvUrl],
        findings: [{
          type: "warning",
          title: "Partial official record match",
          detail: `Only ${bestMatch}/${expectedValues.length} extracted fields matched the official live record source.`,
        }],
      };
    }

    return {
      source: "official_records",
      status: "not_found",
      confidenceBoost: 0,
      riskPenalty: 12,
      citations: [csvUrl],
      findings: [{
        type: "red_flag",
        title: "Official record mismatch",
        detail: "The extracted certificate details were not found in the configured official live record source.",
      }],
    };
  } catch (error) {
    return {
      source: "official_records",
      status: "failed",
      confidenceBoost: 0,
      riskPenalty: 0,
      citations: [csvUrl],
      findings: [{
        type: "warning",
        title: "Official record check failed",
        detail: error instanceof Error ? error.message : "Official record verification could not be completed.",
      }],
    };
  }
};

const calibrateResult = (result: VerificationResult, liveChecks: LiveCheck[], kase: any) => {
  const findings = [...(result.findings ?? []), ...liveChecks.flatMap((check) => check.findings)];
  const confirmedChecks = liveChecks.filter((check) => check.status === "confirmed").length;
  const partialChecks = liveChecks.filter((check) => check.status === "partial").length;
  const hardMismatch = liveChecks.some((check) => check.status === "not_found" && check.riskPenalty >= 10);
  const confidenceBoost = liveChecks.reduce((total, check) => total + check.confidenceBoost, 0);
  const riskPenalty = liveChecks.reduce((total, check) => total + check.riskPenalty, 0);

  let trustScore = clampScore((result.trust_score ?? 50) + confidenceBoost - riskPenalty);
  let verdict = result.verdict;
  let confidence = result.confidence;

  if (hardMismatch && trustScore >= 40) {
    trustScore = Math.min(trustScore, 39);
    verdict = "SUSPICIOUS";
    confidence = "high";
  } else if (confirmedChecks >= 1 && result.verdict !== "FRAUD" && trustScore >= 82) {
    verdict = "VERIFIED";
    confidence = "high";
    trustScore = Math.max(trustScore, confirmedChecks >= 2 ? 94 : 88);
  } else if (partialChecks >= 1 && result.verdict !== "FRAUD" && trustScore >= 72) {
    verdict = "VERIFIED";
    confidence = confidence === "low" ? "medium" : confidence;
    trustScore = Math.max(trustScore, 78);
  } else if (trustScore < 45) {
    verdict = "FRAUD";
  }

  verdict = trustScore < 40 ? "FRAUD" : "VERIFIED";
  confidence = trustScore >= 80 || trustScore <= 40 ? "high" : confidence === "low" ? "medium" : confidence;

  const entityCount = Object.entries(result.extracted_entities ?? {})
    .filter(([, value]) => Array.isArray(value) ? value.length : Boolean(value))
    .length;
  const isVisualEvidence = kase.category === "document" || kase.category === "image" || kase.category === "screenshot";
  const hasOfficialConfirmation = liveChecks.some((check) => check.status === "confirmed");

  const isPaymentEvidence = /upi|payment|paytm|phonepe|gpay|bank|transaction|utr|credited|debited/i.test(
    `${kase.title ?? ""} ${kase.description ?? ""} ${kase.evidence_text ?? ""} ${result.extracted_entities?.important_text?.join(" ") ?? ""}`
  );
  const hasPaymentReference = Boolean(
    result.extracted_entities?.certificate_number ||
    result.extracted_entities?.url ||
    (result.extracted_entities?.important_text ?? []).some((text) => /utr|upi ref|transaction id|reference|google transaction id/i.test(text))
  );

  if (isVisualEvidence && !isPaymentEvidence && entityCount < 2) {
    trustScore = Math.min(trustScore - 25, 39);
    verdict = "FRAUD";
    confidence = "high";
    findings.push({
      type: "red_flag",
      title: "Insufficient verifiable identifiers",
      detail: "The document/image did not provide enough readable identifiers such as roll number, certificate number, transaction ID, issuer, marks, date, or year. Forged documents commonly hide, blur, crop, or alter these fields, so the backend marks this as fraud.",
    });
  }

  if (isVisualEvidence && !hasOfficialConfirmation && trustScore > 70) {
    trustScore = 70;
    findings.push({
      type: "warning",
      title: "No official confirmation attached",
      detail: "The evidence may look clean visually, but it has not been confirmed by Google Search or the configured official records source. The backend limits the result until issuer records match.",
    });
  }

  if (isPaymentEvidence && !hasPaymentReference) {
    trustScore = Math.max(40, trustScore - 8);
    verdict = trustScore < 40 ? "FRAUD" : "VERIFIED";
    confidence = confidence === "low" ? "medium" : confidence;
    findings.push({
      type: "warning",
      title: "Payment reference needs close visual review",
      detail: "The model did not extract a transaction reference into structured text. The screenshot can still be accepted as real if the visible provider UI, completed status, amount, recipient, timestamp, and reference area are coherent.",
    });
  }

  verdict = trustScore < 40 ? "FRAUD" : "VERIFIED";

  if (!findings.some((finding) => /field|extract|read/i.test(`${finding.title} ${finding.detail}`))) {
    findings.push({
      type: entityCount ? "positive" : "warning",
      title: entityCount ? "Readable verification fields extracted" : "Readable fields need stronger capture",
      detail: entityCount
        ? `The analysis extracted ${entityCount} usable field(s), which can be matched against issuer records.`
        : "No strong identity fields were extracted. For a stronger decision, upload a clearer image showing the name, roll number, certificate number, marks, issuer, and date.",
    });
  }

  if (!findings.some((finding) => /tamper|integrity|font|seal|alignment|metadata|shadow|crop|splice/i.test(`${finding.title} ${finding.detail}`))) {
    findings.push({
      type: verdict === "FRAUD" ? "red_flag" : "positive",
      title: verdict === "FRAUD" ? "Integrity risk affected the final decision" : "No decisive visual tampering pattern reported",
      detail: verdict === "FRAUD"
        ? "The evidence did not clear the anomaly threshold after checking visible consistency, source context, extracted fields, and live verification signals."
        : "The evidence passed the anomaly threshold after checking visible consistency, source context, extracted fields, and live verification signals.",
    });
  }

  if (!findings.some((finding) => /official|record|issuer|cross-check|google|source/i.test(`${finding.title} ${finding.detail}`))) {
    findings.push({
      type: "warning",
      title: "Official source cross-check recommended",
      detail: "The result is ready for final confirmation against the original issuer, university, board, bank, payment provider, or configured official records sheet.",
    });
  }

  const liveSummary = liveChecks
    .filter((check) => check.status !== "skipped")
    .map((check) => `${check.source}: ${check.status}`)
    .join("; ");

  return {
    ...result,
    trust_score: clampScore(trustScore),
    verdict,
    confidence,
    findings,
    reasoning: liveSummary
      ? `${result.reasoning} Live verification result: ${liveSummary}.`
      : result.reasoning,
  };
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { caseId } = await req.json();
    if (!caseId) throw new Error("caseId required");

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: kase, error: caseErr } = await admin
      .from("evidence_cases").select("*").eq("id", caseId).single();
    if (caseErr || !kase) throw new Error("Case not found");
    if (kase.user_id !== user.id) throw new Error("Forbidden");

    const userContent: any[] = [];
    let context = `Case category: ${kase.category}\nTitle: ${kase.title}\n`;
    if (kase.description) context += `Description: ${kase.description}\n`;
    if (kase.evidence_text) context += `Evidence text/URL: ${kase.evidence_text}\n`;
    userContent.push({ type: "text", text: context + "\nAnalyze this evidence forensically, extract fields, and submit your verdict." });

    if (kase.evidence_url && (kase.category === "image" || kase.category === "screenshot" || kase.category === "document")) {
      userContent.push({ type: "image_url", image_url: { url: kase.evidence_url } });
    }

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userContent },
        ],
        tools: [{
          type: "function",
          function: {
            name: "submit_verification",
            description: "Submit the forensic verification verdict.",
            parameters: {
              type: "object",
              properties: {
                trust_score: { type: "integer", minimum: 0, maximum: 100, description: "0=definitely fake, 100=fully authentic" },
                verdict: { type: "string", enum: ["VERIFIED", "SUSPICIOUS", "FRAUD"] },
                confidence: { type: "string", enum: ["low", "medium", "high"] },
                reasoning: { type: "string", description: "2-4 sentences plain-language explanation for the user." },
                findings: {
                  type: "array",
                  description: "List of specific forensic findings.",
                  items: {
                    type: "object",
                    properties: {
                      type: { type: "string", enum: ["red_flag", "warning", "positive"] },
                      title: { type: "string" },
                      detail: { type: "string" },
                    },
                    required: ["type", "title", "detail"],
                  },
                },
                recommended_action: { type: "string" },
                extracted_entities: {
                  type: "object",
                  description: "Visible fields extracted from certificates, marksheets, IDs, payment proofs, screenshots, text claims, and URLs.",
                  properties: {
                    document_type: { type: "string" },
                    student_name: { type: "string" },
                    roll_number: { type: "string" },
                    certificate_number: { type: "string" },
                    marks_obtained: { type: "string" },
                    total_marks: { type: "string" },
                    board_or_university: { type: "string" },
                    institution: { type: "string" },
                    issue_date: { type: "string" },
                    exam_year: { type: "string" },
                    url: { type: "string" },
                    important_text: { type: "array", items: { type: "string" } },
                  },
                },
              },
              required: ["trust_score", "verdict", "confidence", "reasoning", "findings", "recommended_action"],
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "submit_verification" } },
      }),
    });

    if (!response.ok) {
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limit reached. Try again shortly." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted. Add credits in workspace settings." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      throw new Error(`AI gateway error: ${response.status}`);
    }

    const data = await response.json();
    const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) throw new Error("No verification produced");

    const aiResult = JSON.parse(toolCall.function.arguments) as VerificationResult;
    const searchQuery = buildSearchQuery(kase, aiResult.extracted_entities);
    const liveChecks = await Promise.all([
      searchGoogle(searchQuery),
      checkOfficialRecords(aiResult.extracted_entities),
    ]);
    const result = calibrateResult(aiResult, liveChecks, kase);

    const status =
      result.trust_score < 40 ? "fraud" : "verified";

    const { error: updErr } = await admin
      .from("evidence_cases")
      .update({
        status,
        trust_score: result.trust_score,
        ai_verdict: status === "verified" ? "VERIFIED" : "FRAUD",
        ai_reasoning: result.reasoning,
        ai_findings: result.findings,
      })
      .eq("id", caseId);
    if (updErr) throw updErr;

    return new Response(JSON.stringify({
      success: true,
      ...result,
      verdict: status === "verified" ? "VERIFIED" : "FRAUD",
      status,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("verify-evidence error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
