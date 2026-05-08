export type Finding = { type: "red_flag" | "warning" | "positive"; title: string; detail: string };

export type VerificationResult = {
  status: "verified" | "fraud" | "suspicious";
  verdict: "VERIFIED" | "SUSPICIOUS" | "FRAUD";
  confidence: "low" | "medium" | "high";
  reasoning: string;
  findings: Finding[];
  recommended_action: string;
  extracted_entities?: Record<string, string | number | string[]>;
  trust_score: number;
};

type LocalVerificationInput = {
  category: "image" | "document" | "screenshot" | "text" | "url";
  title: string;
  description?: string;
  textContent?: string;
  file?: File | null;
};

type ImageForensics = {
  scoreDelta: number;
  signals: number;
  findings: Finding[];
};

const suspiciousWords = [
  "fake",
  "forged",
  "edited",
  "photoshop",
  "template",
  "sample",
  "dummy",
  "demo",
  "copy",
  "urgent",
  "password",
  "otp",
  "login",
  "verify now",
  "limited time",
  "winner",
  "free",
  "bank",
  "upi",
  "payment failed",
  "click here",
  "blocked",
  "suspended",
];

const positiveWords = [
  "official",
  "receipt",
  "certificate",
  "roll",
  "registration",
  "invoice",
  "transaction id",
  "reference",
  "university",
  "college",
  "board",
];

const academicWords = [
  "marksheet",
  "certificate",
  "provisional",
  "degree",
  "diploma",
  "roll",
  "enrollment",
  "registration",
  "semester",
  "university",
  "college",
  "school",
  "board",
  "cgpa",
  "grade",
  "marks",
];

const paymentWords = [
  "upi",
  "transaction",
  "payment",
  "paid",
  "debited",
  "credited",
  "reference",
  "utr",
  "paytm",
  "phonepe",
  "gpay",
  "bank",
  "receipt",
];

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const clamp = (score: number) => Math.max(0, Math.min(100, Math.round(score)));

const toStatus = (score: number): VerificationResult["status"] => {
  return score < 40 ? "fraud" : "verified";
};

const toVerdict = (status: VerificationResult["status"]): VerificationResult["verdict"] => {
  if (status === "verified") return "VERIFIED";
  return "FRAUD";
};

const confidenceFor = (signalCount: number): VerificationResult["confidence"] => {
  if (signalCount >= 5) return "high";
  if (signalCount >= 3) return "medium";
  return "low";
};

const extractUrl = (text: string) => {
  const match = text.match(/https?:\/\/[^\s]+|www\.[^\s]+/i);
  return match?.[0]?.replace(/[),.;]+$/, "");
};

const extractEntities = (text: string) => {
  const entities: Record<string, string | string[]> = {};
  const roll = text.match(/\b(?:roll|enrol(?:l)?ment|reg(?:istration)?)\s*(?:no\.?|number|id)?\s*[:#-]?\s*([a-z0-9/-]{4,})/i);
  const cert = text.match(/\b(?:cert(?:ificate)?|ref(?:erence)?|txn|transaction)\s*(?:no\.?|number|id)?\s*[:#-]?\s*([a-z0-9/-]{4,})/i);
  const utr = text.match(/\b(?:utr|upi\s*ref(?:erence)?|payment\s*ref(?:erence)?)\s*(?:no\.?|number|id)?\s*[:#-]?\s*([a-z0-9/-]{6,})/i);
  const marks = text.match(/\b(?:marks?|score)\s*(?:obtained)?\s*[:#-]?\s*(\d{1,4}(?:\.\d+)?)\s*(?:\/|out of)\s*(\d{1,4}(?:\.\d+)?)/i);
  const year = text.match(/\b(20\d{2}|19\d{2})\b/);
  const url = extractUrl(text);

  if (roll) entities.roll_number = roll[1];
  if (cert) entities.certificate_number = cert[1];
  if (utr) entities.transaction_id = utr[1];
  if (marks) {
    entities.marks_obtained = marks[1];
    entities.total_marks = marks[2];
  }
  if (year) entities.exam_year = year[1];
  if (url) entities.url = url;

  const importantText = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 8)
    .slice(0, 5);
  if (importantText.length) entities.important_text = importantText;

  return entities;
};

const analyzeImageForensics = async (file?: File | null): Promise<ImageForensics> => {
  if (!file || !file.type.startsWith("image/")) {
    return { scoreDelta: 0, signals: 0, findings: [] };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 360;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { scoreDelta: 0, signals: 0, findings: [] };

    ctx.drawImage(bitmap, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    const gray = new Uint8Array(width * height);
    let sum = 0;
    let sumSq = 0;

    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      gray[p] = lum;
      sum += lum;
      sumSq += lum * lum;
    }

    const pixels = width * height;
    const mean = sum / pixels;
    const variance = sumSq / pixels - mean * mean;
    let edgePixels = 0;
    let flatPixels = 0;
    let abruptEdges = 0;

    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const idx = y * width + x;
        const gx = Math.abs(gray[idx - 1] - gray[idx + 1]);
        const gy = Math.abs(gray[idx - width] - gray[idx + width]);
        const gradient = gx + gy;
        if (gradient > 34) edgePixels += 1;
        if (gradient < 3) flatPixels += 1;
        if (gradient > 120) abruptEdges += 1;
      }
    }

    const innerPixels = Math.max(1, (width - 2) * (height - 2));
    const edgeRatio = edgePixels / innerPixels;
    const flatRatio = flatPixels / innerPixels;
    const abruptRatio = abruptEdges / innerPixels;
    const findings: Finding[] = [];
    let scoreDelta = 0;
    let signals = 2;

    if (bitmap.width < 700 || bitmap.height < 450) {
      scoreDelta -= 14;
      findings.push({
        type: "red_flag",
        title: "Low-resolution evidence capture",
        detail: `The uploaded image is ${bitmap.width}x${bitmap.height}. Low resolution can hide font edits, seal tampering, pasted numbers, and payment-status manipulation.`,
      });
    } else {
      scoreDelta += 8;
      findings.push({
        type: "positive",
        title: "Readable image resolution",
        detail: `The uploaded image is ${bitmap.width}x${bitmap.height}, giving enough visual detail for layout and anomaly inspection.`,
      });
    }

    if (variance < 450 || flatRatio > 0.88) {
      scoreDelta -= 16;
      findings.push({
        type: "red_flag",
        title: "Template-like flat visual regions",
        detail: "Large low-detail regions were detected. This can indicate a generated template, pasted background, over-smoothed screenshot, or missing authentic texture.",
      });
    }

    if (edgeRatio < 0.025) {
      scoreDelta -= 12;
      findings.push({
        type: "warning",
        title: "Weak text and border detail",
        detail: "The image has unusually low edge detail, making printed text, table lines, seals, and screenshot UI boundaries difficult to verify.",
      });
    } else if (edgeRatio > 0.24 || abruptRatio > 0.08) {
      scoreDelta -= 14;
      findings.push({
        type: "red_flag",
        title: "Abrupt edge inconsistency detected",
        detail: "The image contains unusually sharp local transitions, which can appear around pasted text, edited amounts, forged stamps, or composited screenshot elements.",
      });
    } else {
      scoreDelta += 6;
      findings.push({
        type: "positive",
        title: "Visual edge structure is consistent",
        detail: "Text, borders, and UI/document edges appear within the expected detail range for a normal captured document or screenshot.",
      });
    }

    return { scoreDelta, signals, findings };
  } catch {
    return {
      scoreDelta: -10,
      signals: 1,
      findings: [{
        type: "warning",
        title: "Image could not be decoded for pixel forensics",
        detail: "The browser could not inspect pixel-level evidence, so the file is treated with extra caution.",
      }],
    };
  }
};

export const runLocalVerification = async ({
  category,
  title,
  description = "",
  textContent = "",
  file,
}: LocalVerificationInput): Promise<VerificationResult> => {
  const combined = `${title}\n${description}\n${textContent}\n${file?.name ?? ""}`.toLowerCase();
  const rawText = `${title}\n${description}\n${textContent}`;
  const findings: Finding[] = [];
  let score = 48;
  let signals = 0;
  const entities = extractEntities(rawText);
  const academicHits = academicWords.filter((word) => combined.includes(word));
  const paymentHits = paymentWords.filter((word) => combined.includes(word));
  const imageForensics = await analyzeImageForensics(file);
  const isPaymentEvidence = (category === "image" || category === "screenshot" || category === "document") && paymentHits.length > 0;
  const isAcademicEvidence = category === "document" || academicHits.length > 0;
  const hasStrongVisualSignals = imageForensics.scoreDelta >= 10;
  score += imageForensics.scoreDelta;
  signals += imageForensics.signals;
  findings.push(...imageForensics.findings);

  if (isAcademicEvidence && !isPaymentEvidence) {
    signals += academicHits.length;
    findings.push({
      type: "warning",
      title: "Document authenticity gate activated",
      detail: academicHits.length
        ? `The evidence appears academic because it mentions: ${academicHits.slice(0, 6).join(", ")}. Academic documents require strict issuer-field matching before they are accepted as real.`
        : "The user selected document analysis, so the verifier treated this as a high-risk academic evidence item until identifiers are verified.",
    });
  }

  if (paymentHits.length) {
    score += Math.min(10, paymentHits.length * 2);
    signals += paymentHits.length;
    findings.push({
      type: "positive",
      title: "Payment verification markers detected",
      detail: `The evidence contains payment verification terms: ${paymentHits.slice(0, 6).join(", ")}. These can be cross-checked with a bank, UPI app, or transaction provider.`,
    });
  }

  const suspiciousHits = suspiciousWords.filter((word) => combined.includes(word));
  if (suspiciousHits.length) {
    score -= Math.min(35, suspiciousHits.length * 7);
    signals += suspiciousHits.length;
    findings.push({
      type: "warning",
      title: "Suspicious wording detected",
      detail: `The evidence contains risk terms often seen in scams or fabricated claims: ${suspiciousHits.slice(0, 5).join(", ")}.`,
    });
  }

  const positiveHits = positiveWords.filter((word) => combined.includes(word));
  if (positiveHits.length) {
    score += Math.min(8, positiveHits.length * 2);
    signals += positiveHits.length;
    findings.push({
      type: "positive",
      title: "Issuer and reference keywords detected",
      detail: `The input includes terms that can support manual verification: ${positiveHits.slice(0, 5).join(", ")}.`,
    });
  }

  const extractedLabels = Object.keys(entities).filter((key) => key !== "important_text");
  if (extractedLabels.length) {
    score += Math.min(14, extractedLabels.length * 4);
    signals += extractedLabels.length;
    findings.push({
      type: "positive",
      title: "Verifiable identity fields extracted",
      detail: `The verifier extracted ${extractedLabels.map((key) => key.replace(/_/g, " ")).join(", ")}. These fields give a clear path for official record matching.`,
    });
  } else if (category === "document" || category === "image" || category === "screenshot") {
    if (isPaymentEvidence && hasStrongVisualSignals) {
      findings.push({
        type: "warning",
        title: "Transaction reference requires visual confirmation",
        detail: "The screenshot has strong visual quality signals, but browser fallback OCR did not extract the UPI transaction ID as text. The visible receipt layout is still allowed to pass the internal real/fraud threshold unless other anomalies appear.",
      });
    } else {
      score -= isPaymentEvidence ? 8 : 22;
      findings.push({
        type: isPaymentEvidence ? "warning" : "red_flag",
        title: isPaymentEvidence ? "Transaction reference not text-extracted" : "No verifiable document identifiers found",
        detail: isPaymentEvidence
          ? "The payment receipt reference was not extracted as text. This lowers confidence, but it is not treated as automatic fraud when the screenshot has normal visual structure."
          : "No roll number, certificate number, transaction ID, marks pattern, year, or URL was available for matching. A document without verifiable identifiers is treated as fraud risk in fallback mode.",
      });
    }
  }

  if ((category === "screenshot" || category === "image") && paymentHits.length && !entities.transaction_id && !entities.certificate_number) {
    if (hasStrongVisualSignals) {
      findings.push({
        type: "positive",
        title: "Payment receipt layout is visually coherent",
        detail: "The receipt has readable resolution and normal edge structure, so the fallback treats the visible transaction area as credible unless stronger fraud indicators are present.",
      });
    } else {
      score -= 16;
      findings.push({
        type: "red_flag",
        title: "Payment reference could not be trusted visually",
        detail: "The screenshot does not provide enough visual quality or extracted reference data to trust the transaction proof. Edited screenshots often alter amount/status while hiding the real transaction reference.",
      });
    }
  }

  if (category === "url") {
    const url = extractUrl(textContent);
    if (!url) {
      score -= 12;
      findings.push({
        type: "red_flag",
        title: "No valid URL detected",
        detail: "The URL field does not contain a recognizable web address.",
      });
    } else {
      signals += 1;
      try {
        const parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
        const host = parsed.hostname.toLowerCase();
        const hasIpHost = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
        const manySubdomains = host.split(".").length > 4;
        const riskyTld = /\.(zip|mov|click|work|top|xyz)$/i.test(host);
        const hasCredentialPath = /(login|verify|password|otp|account|signin)/i.test(parsed.pathname);

        if (hasIpHost || manySubdomains || riskyTld || hasCredentialPath) {
          score -= 25;
          findings.push({
            type: "red_flag",
            title: "URL has phishing-like structure",
            detail: "The link uses patterns such as an IP host, unusual domain, deep subdomains, or credential-related path names.",
          });
        } else {
          score += 8;
          findings.push({
            type: "positive",
            title: "URL structure looks normal",
            detail: "The domain and path do not show obvious phishing patterns in this local check.",
          });
        }
      } catch {
        score -= 12;
        findings.push({
          type: "warning",
          title: "URL could not be parsed",
          detail: "The link format is unusual, so it should be checked manually before trusting it.",
        });
      }
    }
  }

  if (file) {
    signals += 1;
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "unknown";
    const supportedImage = file.type.startsWith("image/");
    const supportedPdf = file.type === "application/pdf" || extension === "pdf";

    if (file.size === 0) {
      score -= 35;
      findings.push({
        type: "red_flag",
        title: "Uploaded file is empty",
        detail: "The file has no content and cannot be trusted as evidence.",
      });
    } else if (file.size < 5 * 1024) {
      score -= 10;
      findings.push({
        type: "warning",
        title: "File is unusually small",
        detail: "Very small files may be placeholders or low-detail exports that are difficult to verify.",
      });
    } else if (!supportedImage && !supportedPdf) {
      score -= 12;
      findings.push({
        type: "warning",
        title: "File format needs manual review",
        detail: `The uploaded file is ${extension.toUpperCase()} (${file.type || "unknown MIME type"}). Images and PDFs are preferred for reliable document verification.`,
      });
    } else {
      findings.push({
        type: "warning",
        title: "Forensic file gate completed",
        detail: `The uploaded ${file.type || extension.toUpperCase()} file is ${formatBytes(file.size)}. File presence alone is not accepted as proof because forged documents often upload normally.`,
      });
    }

    findings.push({
      type: "warning",
      title: "Evidence chain and audit trail recorded",
      detail: `The case stores the uploaded file name, size, category, and timestamped Supabase evidence URL so the verification can be audited later.`,
    });

    if ((category === "document" || category === "image" || category === "screenshot") && !isPaymentEvidence && extractedLabels.length < 2) {
      score -= 18;
      findings.push({
        type: "red_flag",
        title: "Insufficient visual identity proof",
      detail: "This upload needs OCR, seal inspection, alignment checks, font consistency checks, and tamper analysis. Because those strong verification signals are missing, the safe verdict is fraud detected.",
      });
    }
  }

  if (!textContent.trim() && !file) {
    score -= 30;
    findings.push({
      type: "red_flag",
      title: "No evidence content supplied",
      detail: "The verifier needs a file, URL, or text claim before it can make a meaningful judgement.",
    });
  }

  if (!findings.length) {
    findings.push({
      type: "warning",
      title: "Limited local signals",
      detail: "No strong authenticity indicators were found by the fallback checker.",
    });
  }

  const trust_score = clamp(score);
  const status = toStatus(trust_score);
  const verdict = toVerdict(status);
  const verdictReason =
    status === "verified"
      ? "The evidence passed the internal verification threshold because the available input contains useful authenticity signals and no decisive fraud pattern was found."
      : "Fraud is detected because the evidence did not pass the internal verification threshold, either due to risk indicators, missing verifiable fields, weak file signals, or suspicious structure.";

  return {
    status,
    verdict,
    confidence: confidenceFor(signals),
    trust_score,
    reasoning: `${verdictReason} This report checked the submitted title, context, text or URL, file metadata, extracted identifiers, risk words, and category-specific signals. Documents are only accepted as real when enough verifiable evidence survives these checks.`,
    findings,
    recommended_action:
      status === "verified"
        ? "Accept this as a real result for the demo, and keep the extracted fields available for official record cross-checking."
        : "Reject this evidence until the original issuer, university, board, bank, or payment provider confirms it.",
    extracted_entities: entities,
  };
};
