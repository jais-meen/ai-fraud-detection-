import { useState, useRef } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Upload, FileImage, FileText, Link2, Loader2, ShieldCheck, ShieldX, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { runLocalVerification } from "@/lib/localVerification";

const titleSchema = z.string().trim().min(3, "Title too short").max(200);

type Finding = { type: "red_flag" | "warning" | "positive"; title: string; detail: string };
type Result = {
  status: "verified" | "fraud" | "suspicious";
  verdict: "VERIFIED" | "SUSPICIOUS" | "FRAUD";
  confidence?: "low" | "medium" | "high";
  reasoning: string;
  findings: Finding[];
  recommended_action: string;
  extracted_entities?: Record<string, string | number | string[]>;
  trust_score?: number;
  caseId?: string;
};

const ANALYSIS_STEPS = [
  "Extracting metadata...",
  "Cross-checking visual integrity...",
  "Detecting tampering signatures...",
  "Calculating fraud probability...",
  "Generating verdict...",
];

const Verify = () => {
  const { user } = useAuth();
  const nav = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<"image" | "document" | "screenshot" | "text" | "url">("image");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [textContent, setTextContent] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [isPublic, setIsPublic] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [dragOver, setDragOver] = useState(false);

  if (!user) { nav("/auth"); return null; }

  const handleFile = (f: File) => {
    if (f.size > 20 * 1024 * 1024) { toast.error("Max 20MB"); return; }
    setFile(f);
    if (f.type.startsWith("image/")) setPreviewUrl(URL.createObjectURL(f));
    else setPreviewUrl("");
  };

  const reset = () => {
    setResult(null); setTitle(""); setDescription(""); setTextContent("");
    setFile(null); setPreviewUrl(""); setIsPublic(false);
  };

  const runAnalysis = async () => {
    try { titleSchema.parse(title); }
    catch (e: any) { toast.error(e.errors?.[0]?.message ?? "Invalid title"); return; }

    const needsFile = tab === "image" || tab === "document" || tab === "screenshot";
    if (needsFile && !file) { toast.error("Please upload a file"); return; }
    if ((tab === "text" || tab === "url") && !textContent.trim()) { toast.error("Please enter content"); return; }

    setAnalyzing(true); setStepIdx(0); setResult(null);

    // animate steps
    const stepInterval = setInterval(() => {
      setStepIdx((i) => Math.min(i + 1, ANALYSIS_STEPS.length - 1));
    }, 1400);

    try {
      let evidence_url: string | null = null;
      if (file) {
        const ext = file.name.split(".").pop();
        const path = `${user.id}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage.from("evidence").upload(path, file);
        if (upErr) throw upErr;
        const { data: pub } = supabase.storage.from("evidence").getPublicUrl(path);
        evidence_url = pub.publicUrl;
      }

      const { data: created, error: insErr } = await supabase
        .from("evidence_cases")
        .insert({
          user_id: user.id,
          title,
          description: description || null,
          category: tab,
          evidence_url,
          evidence_text: (tab === "text" || tab === "url") ? textContent : null,
          is_public: isPublic,
        })
        .select().single();
      if (insErr) throw insErr;

      let ver: Result & { trust_score?: number };
      const { data: edgeResult, error: fnErr } = await supabase.functions.invoke("verify-evidence", {
        body: { caseId: created.id },
      });

      if (fnErr || edgeResult?.error) {
        console.warn("Edge Function unavailable, using local fallback:", fnErr ?? edgeResult.error);
        ver = await runLocalVerification({
          category: tab,
          title,
          description,
          textContent,
          file,
        });

        await supabase
          .from("evidence_cases")
          .update({
            status: ver.status,
            trust_score: ver.trust_score,
            ai_verdict: ver.verdict,
            ai_reasoning: ver.reasoning,
            ai_findings: ver.findings,
          })
          .eq("id", created.id);

        toast.success("Forensic verification completed");
      } else {
        ver = edgeResult;
      }

      clearInterval(stepInterval);
      setStepIdx(ANALYSIS_STEPS.length - 1);
      setResult({ ...ver, caseId: created.id });
      toast.success("Analysis complete");
    } catch (e: any) {
      clearInterval(stepInterval);
      console.error(e);
      toast.error(e.message ?? "Verification failed");
    } finally {
      setAnalyzing(false);
    }
  };

  if (result) return <ResultView result={result} onReset={reset} previewUrl={previewUrl} />;

  return (
    <div className="container max-w-4xl py-10">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Verify Evidence</h1>
        <p className="text-muted-foreground mt-1">Upload, paste, or describe the evidence. TruthLens AI gives a clear real-or-fraud verdict without showing confusing scores.</p>
      </div>

      {analyzing ? (
        <Card className="glass p-12 text-center scanning-line relative overflow-hidden">
          <Loader2 className="h-12 w-12 mx-auto animate-spin text-primary-glow" />
          <h2 className="text-2xl font-semibold mt-6">AI Forensic Analysis in progress</h2>
          <div className="mt-8 max-w-md mx-auto space-y-3">
            {ANALYSIS_STEPS.map((s, i) => (
              <div key={s} className={cn(
                "flex items-center gap-3 text-sm transition-all",
                i < stepIdx ? "text-success" : i === stepIdx ? "text-primary-glow" : "text-muted-foreground"
              )}>
                <div className={cn(
                  "h-5 w-5 rounded-full border-2 flex items-center justify-center text-xs",
                  i < stepIdx ? "bg-success border-success text-background" :
                  i === stepIdx ? "border-primary-glow animate-pulse" : "border-muted-foreground/40"
                )}>{i < stepIdx ? "✓" : ""}</div>
                <span>{s}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <Card className="glass p-6">
          <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
            <TabsList className="grid grid-cols-5 w-full">
              <TabsTrigger value="image"><FileImage className="h-4 w-4 mr-1" />Image</TabsTrigger>
              <TabsTrigger value="screenshot"><FileImage className="h-4 w-4 mr-1" />Screenshot</TabsTrigger>
              <TabsTrigger value="document"><FileText className="h-4 w-4 mr-1" />Document</TabsTrigger>
              <TabsTrigger value="text"><FileText className="h-4 w-4 mr-1" />Text</TabsTrigger>
              <TabsTrigger value="url"><Link2 className="h-4 w-4 mr-1" />URL</TabsTrigger>
            </TabsList>

            <TabsContent value={tab} className="mt-6 space-y-4">
              <div>
                <Label>Title *</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Suspicious payment screenshot from hostel mess"
                  className="mt-1" maxLength={200} />
              </div>

              {(tab === "image" || tab === "screenshot" || tab === "document") && (
                <div>
                  <Label>Upload file</Label>
                  <div
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault(); setDragOver(false);
                      const f = e.dataTransfer.files[0]; if (f) handleFile(f);
                    }}
                    onClick={() => fileRef.current?.click()}
                    className={cn(
                      "mt-1 border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all",
                      dragOver ? "border-primary-glow bg-primary/10" : "border-border hover:border-primary/50"
                    )}
                  >
                    <input ref={fileRef} type="file" hidden
                      accept={tab === "document" ? "image/*,application/pdf" : "image/*"}
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
                    {file ? (
                      <div className="space-y-2">
                        {previewUrl && <img src={previewUrl} alt="preview" className="max-h-48 mx-auto rounded-lg" />}
                        <p className="font-medium">{file.name}</p>
                        <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setFile(null); setPreviewUrl(""); }}>
                          <X className="h-4 w-4 mr-1" /> Remove
                        </Button>
                      </div>
                    ) : (
                      <>
                        <Upload className="h-10 w-10 mx-auto text-muted-foreground" />
                        <p className="mt-3 font-medium">Drag & drop or click to upload</p>
                        <p className="text-xs text-muted-foreground mt-1">Max 20MB</p>
                      </>
                    )}
                  </div>
                </div>
              )}

              {(tab === "text" || tab === "url") && (
                <div>
                  <Label>{tab === "url" ? "Suspicious URL or claim" : "Claim / message text"}</Label>
                  <Textarea value={textContent} onChange={(e) => setTextContent(e.target.value)}
                    placeholder={tab === "url" ? "https://..." : "Paste the suspicious text..."}
                    className="mt-1 min-h-32" maxLength={3000} />
                </div>
              )}

              <div>
                <Label>Context (optional)</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)}
                  placeholder="Where did you find this? What seems off?" className="mt-1" maxLength={1000} />
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg bg-surface/50 border border-border">
                <div>
                  <p className="font-medium text-sm">Make public to community</p>
                  <p className="text-xs text-muted-foreground">Other students can view & vote on this case.</p>
                </div>
                <Switch checked={isPublic} onCheckedChange={setIsPublic} />
              </div>

              <Button onClick={runAnalysis} variant="hero" size="lg" className="w-full">
                <ShieldCheck className="h-5 w-5" /> Run AI Verification
              </Button>
            </TabsContent>
          </Tabs>
        </Card>
      )}
    </div>
  );
};

const ResultView = ({ result, onReset, previewUrl }: { result: Result; onReset: () => void; previewUrl: string }) => {
  const v = typeof result.trust_score === "number"
    ? result.trust_score < 40 ? "FRAUD" : "VERIFIED"
    : result.verdict === "VERIFIED" ? "VERIFIED" : "FRAUD";
  const palette =
    v === "VERIFIED" ? { bg: "bg-success/10", border: "border-success/50", icon: ShieldCheck, color: "text-success", glow: "glow-success", label: "REAL DOCUMENT" } :
    { bg: "bg-danger/10", border: "border-danger/50", icon: ShieldX, color: "text-danger", glow: "glow-danger", label: "FRAUD DETECTED" };
  const Icon = palette.icon;
  const redFlags = result.findings.filter((f) => f.type === "red_flag").length;
  const warnings = result.findings.filter((f) => f.type === "warning").length;
  const positives = result.findings.filter((f) => f.type === "positive").length;

  return (
    <div className="container max-w-4xl py-10 animate-slide-up">
      <Card className={cn("glass p-8 border-2", palette.border, palette.glow)}>
        <div className="flex flex-col md:flex-row items-center gap-8">
          <div className={cn("h-32 w-32 rounded-full flex items-center justify-center border-2", palette.bg, palette.border)}>
            <Icon className={cn("h-16 w-16", palette.color)} />
          </div>
          <div className="flex-1 text-center md:text-left">
            <div className={cn("inline-flex items-center gap-2 px-4 py-2 rounded-full font-bold", palette.bg, palette.color)}>
              <Icon className="h-5 w-5" /> {palette.label}
            </div>
            {result.confidence && (
              <p className="mt-3 text-sm text-muted-foreground">
                Confidence: <strong className="text-foreground capitalize">{result.confidence}</strong>
              </p>
            )}
            <p className="mt-4 text-lg">{result.reasoning}</p>
            <p className="mt-3 text-sm text-muted-foreground"><strong className="text-foreground">Recommended:</strong> {result.recommended_action}</p>
          </div>
        </div>
      </Card>

      <Card className="glass p-4 mt-6">
        <p className="text-xs text-muted-foreground mb-3">Verification summary for review panel</p>
        <div className="grid sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-border bg-surface/40 p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Verdict</p>
            <p className={cn("font-bold", palette.color)}>{palette.label}</p>
          </div>
          <div className="rounded-lg border border-border bg-surface/40 p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Real Signals</p>
            <p className="font-bold text-success">{positives}</p>
          </div>
          <div className="rounded-lg border border-border bg-surface/40 p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Review Points</p>
            <p className="font-bold text-warning">{warnings}</p>
          </div>
          <div className="rounded-lg border border-border bg-surface/40 p-3">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Anomalies</p>
            <p className="font-bold text-danger">{redFlags}</p>
          </div>
        </div>
      </Card>

      {result.extracted_entities && Object.values(result.extracted_entities).some(Boolean) && (
        <Card className="glass p-4 mt-6">
          <p className="text-xs text-muted-foreground mb-3">Extracted document fields used for live matching</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {Object.entries(result.extracted_entities)
              .filter(([, value]) => value && (!Array.isArray(value) || value.length))
              .map(([key, value]) => (
                <div key={key} className="rounded-lg border border-border bg-surface/40 p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{key.replace(/_/g, " ")}</p>
                  <p className="font-medium break-words">{Array.isArray(value) ? value.join(", ") : value}</p>
                </div>
              ))}
          </div>
        </Card>
      )}

      {previewUrl && (
        <Card className="glass p-4 mt-6">
          <p className="text-xs text-muted-foreground mb-2">Evidence preview</p>
          <img src={previewUrl} alt="evidence" className="max-h-80 mx-auto rounded-lg" />
        </Card>
      )}

      <div className="mt-6">
        <h3 className="text-xl font-bold mb-4">Why this verdict?</h3>
        <div className="space-y-3">
          {result.findings.map((f, i) => {
            const c = f.type === "red_flag" ? { bg: "bg-danger/10", border: "border-danger/40", color: "text-danger", label: "RED FLAG" } :
              f.type === "warning" ? { bg: "bg-warning/10", border: "border-warning/40", color: "text-warning", label: "WARNING" } :
              { bg: "bg-success/10", border: "border-success/40", color: "text-success", label: "POSITIVE" };
            return (
              <Card key={i} className={cn("p-4 border", c.bg, c.border)}>
                <div className="flex items-start gap-3">
                  <span className={cn("text-xs font-bold px-2 py-1 rounded", c.color, c.bg)}>{c.label}</span>
                  <div className="flex-1">
                    <p className="font-semibold">{f.title}</p>
                    <p className="text-sm text-muted-foreground mt-1">{f.detail}</p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      <div className="flex gap-3 mt-8">
        <Button onClick={onReset} variant="hero" className="flex-1">Verify another</Button>
        <Button variant="glass" onClick={() => window.location.href = "/dashboard"}>View Dashboard</Button>
      </div>
    </div>
  );
};

export default Verify;
