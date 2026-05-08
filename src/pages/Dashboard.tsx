import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ShieldCheck, ShieldAlert, ShieldX, Clock, FileSearch, TrendingUp, Plus } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, PieChart, Pie, Cell, LineChart, Line, CartesianGrid } from "recharts";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

type Case = { id: string; title: string; category: string; status: string; created_at: string };

const Dashboard = () => {
  const { user } = useAuth();
  const [cases, setCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    supabase.from("evidence_cases").select("id,title,category,status,created_at")
      .order("created_at", { ascending: false }).limit(50)
      .then(({ data }) => { setCases(data ?? []); setLoading(false); });
  }, [user]);

  const stats = {
    total: cases.length,
    verified: cases.filter(c => c.status === "verified").length,
    fraud: cases.filter(c => c.status === "fraud").length,
    suspicious: cases.filter(c => c.status === "suspicious").length,
    pending: cases.filter(c => c.status === "pending").length,
  };

  const categoryData = ["image", "screenshot", "document", "text", "url"].map(cat => ({
    name: cat, count: cases.filter(c => c.category === cat).length,
  }));

  const statusData = [
    { name: "Verified", value: stats.verified, color: "hsl(142 100% 45%)" },
    { name: "Fraud", value: stats.fraud, color: "hsl(0 100% 65%)" },
    { name: "Suspicious", value: stats.suspicious, color: "hsl(38 95% 55%)" },
    { name: "Pending", value: stats.pending, color: "hsl(217 20% 70%)" },
  ].filter(d => d.value > 0);

  // Trend: cases per day last 7 days
  const trendData = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const day = d.toISOString().slice(0, 10);
    return {
      day: d.toLocaleDateString(undefined, { weekday: "short" }),
      cases: cases.filter(c => c.created_at.slice(0, 10) === day).length,
    };
  });

  return (
    <div className="container py-10">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold">Dashboard</h1>
          <p className="text-muted-foreground mt-1">Your campus fraud intelligence at a glance.</p>
        </div>
        <Link to="/verify"><Button variant="hero" className="gap-2"><Plus className="h-4 w-4" /> New Verification</Button></Link>
      </div>

      {/* Stats cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <StatCard icon={FileSearch} label="Total Cases" value={stats.total} accent="text-primary-glow" />
        <StatCard icon={ShieldCheck} label="Verified" value={stats.verified} accent="text-success" />
        <StatCard icon={ShieldAlert} label="Suspicious" value={stats.suspicious} accent="text-warning" />
        <StatCard icon={ShieldX} label="Fraud Detected" value={stats.fraud} accent="text-danger" />
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-3 gap-6 mb-8">
        <Card className="glass p-6 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold">Activity Trend (7 days)</h3>
            <TrendingUp className="h-4 w-4 text-primary-glow" />
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={trendData}>
              <defs>
                <linearGradient id="lg" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="hsl(190 95% 55%)" />
                  <stop offset="100%" stopColor="hsl(270 70% 60%)" />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" />
              <YAxis stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
              <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }} />
              <Line type="monotone" dataKey="cases" stroke="url(#lg)" strokeWidth={3} dot={{ fill: "hsl(var(--primary-glow))" }} />
            </LineChart>
          </ResponsiveContainer>
        </Card>

        <Card className="glass p-6">
          <h3 className="font-semibold mb-4">Verdict Breakdown</h3>
          {statusData.length ? (
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie data={statusData} dataKey="value" innerRadius={50} outerRadius={90} paddingAngle={4}>
                  {statusData.map((d, i) => <Cell key={i} fill={d.color} />)}
                </Pie>
                <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : <EmptyMini />}
        </Card>
      </div>

      <Card className="glass p-6 mb-8">
        <h3 className="font-semibold mb-4">Cases by Category</h3>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={categoryData}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" />
            <YAxis stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
            <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }} />
            <Bar dataKey="count" fill="hsl(var(--primary))" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      {/* Recent cases */}
      <Card className="glass p-6">
        <h3 className="font-semibold mb-4">Recent Cases</h3>
        {loading ? <p className="text-muted-foreground text-sm">Loading…</p> :
          cases.length === 0 ? (
            <div className="text-center py-12">
              <FileSearch className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
              <p className="text-muted-foreground">No cases yet. Start by verifying evidence.</p>
              <Link to="/verify"><Button variant="hero" className="mt-4">Verify Evidence</Button></Link>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {cases.slice(0, 10).map(c => <CaseRow key={c.id} c={c} />)}
            </div>
          )
        }
      </Card>
    </div>
  );
};

const StatCard = ({ icon: Icon, label, value, accent }: any) => (
  <Card className="glass p-5">
    <div className="flex items-center justify-between">
      <p className="text-sm text-muted-foreground">{label}</p>
      <Icon className={cn("h-5 w-5", accent)} />
    </div>
    <p className="text-3xl font-bold mt-2">{value}</p>
  </Card>
);

const CaseRow = ({ c }: { c: Case }) => {
  const status = c.status;
  const palette =
    status === "verified" ? { color: "bg-success/15 text-success", icon: ShieldCheck } :
    status === "fraud" ? { color: "bg-danger/15 text-danger", icon: ShieldX } :
    status === "suspicious" ? { color: "bg-warning/15 text-warning", icon: ShieldAlert } :
    { color: "bg-muted text-muted-foreground", icon: Clock };
  const Icon = palette.icon;
  return (
    <div className="py-3 flex items-center gap-4">
      <div className={cn("h-10 w-10 rounded-lg flex items-center justify-center", palette.color)}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate">{c.title}</p>
        <p className="text-xs text-muted-foreground">{c.category} • {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}</p>
      </div>
    </div>
  );
};

const EmptyMini = () => <div className="h-[240px] flex items-center justify-center text-sm text-muted-foreground">No data yet</div>;

export default Dashboard;
