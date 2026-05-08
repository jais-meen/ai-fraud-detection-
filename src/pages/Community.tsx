import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ShieldCheck, ShieldX, ShieldAlert, ThumbsUp, ThumbsDown, Trophy, Crown } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";

type PublicCase = {
  id: string; title: string; description: string | null; category: string;
  status: string; trust_score: number | null; ai_verdict: string | null;
  evidence_url: string | null; created_at: string; user_id: string;
  profiles?: { display_name: string | null } | null;
  helpful?: number; not_helpful?: number; my_vote?: string | null;
};

type LeaderEntry = { id: string; display_name: string | null; trust_points: number };

const Community = () => {
  const { user } = useAuth();
  const [cases, setCases] = useState<PublicCase[]>([]);
  const [leaders, setLeaders] = useState<LeaderEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data: c } = await supabase
      .from("evidence_cases")
      .select("id,title,description,category,status,trust_score,ai_verdict,evidence_url,created_at,user_id")
      .eq("is_public", true).order("created_at", { ascending: false }).limit(30);

    const ids = (c ?? []).map(x => x.id);
    const userIds = Array.from(new Set((c ?? []).map(x => x.user_id)));

    const [{ data: votes }, { data: profs }] = await Promise.all([
      ids.length ? supabase.from("case_votes").select("case_id,vote,user_id").in("case_id", ids) : Promise.resolve({ data: [] as any[] }),
      userIds.length ? supabase.from("profiles").select("id,display_name").in("id", userIds) : Promise.resolve({ data: [] as any[] }),
    ]);

    const profMap = new Map((profs ?? []).map((p: any) => [p.id, p]));
    const enriched = (c ?? []).map((cs: any) => {
      const cv = (votes ?? []).filter((v: any) => v.case_id === cs.id);
      return {
        ...cs,
        profiles: profMap.get(cs.user_id) ?? null,
        helpful: cv.filter((v: any) => v.vote === "helpful").length,
        not_helpful: cv.filter((v: any) => v.vote === "not_helpful").length,
        my_vote: user ? cv.find((v: any) => v.user_id === user.id)?.vote ?? null : null,
      };
    });
    setCases(enriched);

    const { data: lb } = await supabase.from("profiles")
      .select("id,display_name,trust_points").order("trust_points", { ascending: false }).limit(10);
    setLeaders(lb ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [user]);

  const vote = async (caseId: string, v: "helpful" | "not_helpful") => {
    if (!user) { toast.error("Sign in to vote"); return; }
    const { error } = await supabase.from("case_votes")
      .upsert({ case_id: caseId, user_id: user.id, vote: v }, { onConflict: "case_id,user_id" });
    if (error) toast.error(error.message); else load();
  };

  return (
    <div className="container py-10 grid lg:grid-cols-[1fr_320px] gap-8">
      <div>
        <h1 className="text-3xl font-bold mb-2">Community Cases</h1>
        <p className="text-muted-foreground mb-6">Public verifications shared by students across campus.</p>

        {loading ? <p className="text-muted-foreground">Loading…</p> :
          cases.length === 0 ? (
            <Card className="glass p-12 text-center">
              <p className="text-muted-foreground">No public cases yet. Be the first to share one!</p>
            </Card>
          ) : (
            <div className="space-y-4">
              {cases.map(c => <CaseCard key={c.id} c={c} onVote={vote} />)}
            </div>
          )}
      </div>

      <aside>
        <Card className="glass p-5 sticky top-24">
          <div className="flex items-center gap-2 mb-4">
            <Trophy className="h-5 w-5 text-warning" />
            <h3 className="font-semibold">Trust Leaderboard</h3>
          </div>
          {leaders.length === 0 ? <p className="text-sm text-muted-foreground">No leaders yet.</p> :
            <div className="space-y-2">
              {leaders.map((l, i) => (
                <div key={l.id} className={cn(
                  "flex items-center gap-3 p-2 rounded-lg",
                  i === 0 && "bg-warning/10 border border-warning/30",
                  i > 0 && i < 3 && "bg-surface/50",
                )}>
                  <div className={cn(
                    "h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold",
                    i === 0 ? "bg-warning text-warning-foreground" :
                    i === 1 ? "bg-muted-foreground/30" :
                    i === 2 ? "bg-warning/30" : "bg-muted/40"
                  )}>
                    {i === 0 ? <Crown className="h-4 w-4" /> : i + 1}
                  </div>
                  <span className="flex-1 truncate text-sm">{l.display_name ?? "Anon"}</span>
                  <Badge variant="outline" className="font-mono">{l.trust_points}</Badge>
                </div>
              ))}
            </div>
          }
          <p className="text-xs text-muted-foreground mt-4">Earn 10 trust points per verified case.</p>
        </Card>
      </aside>
    </div>
  );
};

const CaseCard = ({ c, onVote }: { c: PublicCase; onVote: (id: string, v: "helpful" | "not_helpful") => void }) => {
  const palette =
    c.status === "verified" ? { bg: "bg-success/10 text-success border-success/40", Icon: ShieldCheck, label: "VERIFIED" } :
    c.status === "fraud" ? { bg: "bg-danger/10 text-danger border-danger/40", Icon: ShieldX, label: "FRAUD" } :
    { bg: "bg-warning/10 text-warning border-warning/40", Icon: ShieldAlert, label: "SUSPICIOUS" };
  const I = palette.Icon;
  const initial = (c.profiles?.display_name ?? "A")[0].toUpperCase();

  return (
    <Card className="glass p-5">
      <div className="flex items-start gap-3">
        <Avatar className="h-9 w-9"><AvatarFallback className="bg-primary/20 text-primary-glow">{initial}</AvatarFallback></Avatar>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-sm">{c.profiles?.display_name ?? "Anonymous"}</span>
            <span className="text-xs text-muted-foreground">• {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}</span>
            <Badge variant="outline" className="text-xs">{c.category}</Badge>
          </div>
          <h3 className="font-semibold mt-2">{c.title}</h3>
          {c.description && <p className="text-sm text-muted-foreground mt-1">{c.description}</p>}

          {c.evidence_url && (c.category === "image" || c.category === "screenshot") && (
            <img src={c.evidence_url} alt="" className="mt-3 max-h-64 rounded-lg border border-border" loading="lazy" />
          )}

          <div className={cn("mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-sm font-semibold", palette.bg)}>
            <I className="h-4 w-4" /> {palette.label}
            {c.trust_score != null && <span className="font-mono">• {c.trust_score}/100</span>}
          </div>

          <div className="flex items-center gap-2 mt-4">
            <Button size="sm" variant={c.my_vote === "helpful" ? "default" : "ghost"} onClick={() => onVote(c.id, "helpful")} className="gap-1">
              <ThumbsUp className="h-4 w-4" /> {c.helpful ?? 0}
            </Button>
            <Button size="sm" variant={c.my_vote === "not_helpful" ? "default" : "ghost"} onClick={() => onVote(c.id, "not_helpful")} className="gap-1">
              <ThumbsDown className="h-4 w-4" /> {c.not_helpful ?? 0}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
};

export default Community;