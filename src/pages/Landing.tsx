import { Link } from "react-router-dom";
import { Shield, Zap, Eye, BarChart3, Users, CheckCircle2, ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import heroShield from "@/assets/hero-shield.png";
import { useAuth } from "@/hooks/useAuth";

const features = [
  { icon: Eye, title: "Multi-Modal Detection", desc: "Images, documents, screenshots, text claims & URLs — all verified by one engine." },
  { icon: Zap, title: "Instant AI Forensics", desc: "Sub-10s analysis powered by Gemini vision. Tampering, forgery, deepfake detection." },
  { icon: BarChart3, title: "Trust Score Reports", desc: "0-100 trust score with transparent reasoning, red flags & recommended actions." },
  { icon: Users, title: "Community Verified", desc: "Students report cases, upvote, and earn trust points on the campus leaderboard." },
];

const stats = [
  { label: "Detection Accuracy", value: "98.2%" },
  { label: "Avg. Analysis Time", value: "8.4s" },
  { label: "Cases Verified", value: "Live" },
  { label: "Fraud Categories", value: "12+" },
];

const Landing = () => {
  const { user } = useAuth();
  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="container py-20 md:py-32 grid md:grid-cols-2 gap-12 items-center">
          <div className="animate-slide-up">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass text-xs mb-6">
              <Sparkles className="h-3 w-3 text-cyan" />
              <span>Verified by AI Engine • Trusted by Campus Authority</span>
            </div>
            <h1 className="text-4xl md:text-6xl font-bold leading-tight">
              AI-Powered Campus
              <br />
              <span className="gradient-text">Fraud Detection</span>
            </h1>
            <p className="mt-6 text-lg text-muted-foreground max-w-lg">
              TruthLens 2.0 is an evidence verification system that detects fake screenshots,
              forged documents, manipulated images, and misleading claims — in seconds.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link to={user ? "/verify" : "/auth"}>
                <Button variant="hero" size="xl" className="gap-2">
                  Verify Evidence <ArrowRight className="h-5 w-5" />
                </Button>
              </Link>
              <Link to={user ? "/dashboard" : "/auth"}>
                <Button variant="glass" size="xl">View Dashboard</Button>
              </Link>
            </div>

            <div className="mt-12 grid grid-cols-2 md:grid-cols-4 gap-4">
              {stats.map((s) => (
                <div key={s.label}>
                  <div className="text-2xl md:text-3xl font-bold gradient-text">{s.value}</div>
                  <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="relative flex items-center justify-center">
            <div className="absolute inset-0 bg-primary/20 blur-3xl rounded-full" />
            <img
              src={heroShield}
              alt="TruthLens AI verification shield"
              width={520}
              height={520}
              className="relative animate-float drop-shadow-2xl"
            />
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="container py-20">
        <div className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-bold">Forensic-grade verification, simplified</h2>
          <p className="text-muted-foreground mt-3">Built for campuses. Powered by state-of-the-art vision AI.</p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
          {features.map((f) => (
            <Card key={f.title} className="glass p-6 hover:border-primary/50 transition-all hover:-translate-y-1">
              <div className="h-12 w-12 rounded-lg gradient-primary flex items-center justify-center mb-4">
                <f.icon className="h-6 w-6 text-white" />
              </div>
              <h3 className="font-semibold text-lg">{f.title}</h3>
              <p className="text-sm text-muted-foreground mt-2">{f.desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="container py-20">
        <div className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-bold">How it works</h2>
        </div>
        <div className="grid md:grid-cols-3 gap-6">
          {[
            { n: "01", t: "Upload Evidence", d: "Drag & drop image, document, or paste text/URL." },
            { n: "02", t: "AI Analyzes", d: "Forensic checks: metadata, tampering signs, source cross-check." },
            { n: "03", t: "Trust Verdict", d: "Get a 0–100 score with detailed reasoning and red flags." },
          ].map((s) => (
            <Card key={s.n} className="glass p-8">
              <div className="text-5xl font-bold gradient-text">{s.n}</div>
              <h3 className="text-xl font-semibold mt-4">{s.t}</h3>
              <p className="text-muted-foreground mt-2">{s.d}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="container py-20">
        <Card className="glass p-12 text-center relative overflow-hidden">
          <div className="absolute inset-0 gradient-primary opacity-10" />
          <div className="relative">
            <Shield className="h-12 w-12 mx-auto text-primary-glow mb-4" />
            <h2 className="text-3xl md:text-4xl font-bold">Stop campus fraud before it spreads</h2>
            <p className="text-muted-foreground mt-3 max-w-xl mx-auto">
              Join the platform that's making truth the new default on campus.
            </p>
            <Link to={user ? "/verify" : "/auth"}>
              <Button variant="hero" size="xl" className="mt-8 gap-2">
                Get Started Free <CheckCircle2 className="h-5 w-5" />
              </Button>
            </Link>
          </div>
        </Card>
      </section>

      <footer className="border-t border-border/50 py-8 mt-12">
        <div className="container text-center text-sm text-muted-foreground">
          TruthLens 2.0 • Campus Fraud Evidence Verification System
        </div>
      </footer>
    </div>
  );
};

export default Landing;