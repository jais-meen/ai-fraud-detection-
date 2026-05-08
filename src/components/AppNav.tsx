import { Link, useLocation, useNavigate } from "react-router-dom";
import { Shield, LayoutDashboard, Upload, Users, LogOut, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

const links = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/verify", label: "Verify", icon: Upload },
  { to: "/community", label: "Community", icon: Users },
];

export const AppNav = () => {
  const { user, signOut } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();

  return (
    <header className="sticky top-0 z-50 glass border-b border-border/50">
      <div className="container flex h-16 items-center justify-between">
        <Link to="/" className="flex items-center gap-2 font-bold">
          <div className="relative">
            <Shield className="h-7 w-7 text-primary-glow" />
            <div className="absolute inset-0 blur-md bg-primary/40 -z-10" />
          </div>
          <span className="text-lg gradient-text">TruthLens 2.0</span>
        </Link>

        {user && (
          <nav className="hidden md:flex items-center gap-1">
            {links.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to}>
                <Button
                  variant="ghost"
                  className={cn(
                    "gap-2",
                    loc.pathname === to && "bg-primary/15 text-primary-glow",
                  )}
                >
                  <Icon className="h-4 w-4" /> {label}
                </Button>
              </Link>
            ))}
          </nav>
        )}

        <div>
          {user ? (
            <Button variant="ghost" onClick={async () => { await signOut(); nav("/"); }} className="gap-2">
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          ) : (
            <Link to="/auth">
              <Button variant="hero" className="gap-2">
                <LogIn className="h-4 w-4" /> Sign in
              </Button>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
};