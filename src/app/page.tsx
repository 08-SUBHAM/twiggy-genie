"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { UtensilsCrossed, ShieldCheck, Sparkles, User } from "lucide-react";

interface UserProfile {
  id: string;
  name: string;
  email: string;
  diet: string;
  city: string;
  allergens: string[];
  defaultBudget: number;
}

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setUser(data?.user ?? null))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-stone-200 bg-white/90 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold text-lg text-stone-900">
            <span className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center">
              <UtensilsCrossed className="w-4 h-4" />
            </span>
            Twiggy Genie
          </Link>
          <nav className="flex items-center gap-3 text-sm">
            {loading ? (
              <span className="text-stone-400">Loading...</span>
            ) : user ? (
              <>
                <Link
                  href="/profile"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 hover:bg-stone-50"
                >
                  <User className="w-4 h-4 text-orange-600" />
                  <span>{user.name}</span>
                </Link>
                <button
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg text-stone-600 hover:bg-stone-100"
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-3 py-1.5 rounded-lg text-stone-700 hover:bg-stone-100"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="px-3 py-1.5 rounded-lg bg-orange-600 text-white font-medium hover:bg-orange-700"
                >
                  Sign up
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-4xl mx-auto w-full px-4 py-12 space-y-8">
        <section className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium px-3 py-1 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
            <Sparkles className="w-3.5 h-3.5" />
            Phase 1 Foundation Active
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-stone-900">
            Safe, diet-aware ordering across 6 Indian cities.
          </h1>
          <p className="text-stone-600 text-base sm:text-lg">
            Twiggy Genie connects our Commerce API, remote Streamable HTTP MCP server, and
            guarded AI ordering agent with code-enforced allergen and diet safety.
          </p>

          {user ? (
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-sm space-y-1">
              <p className="font-medium text-stone-900">
                Signed in as {user.name} ({user.city})
              </p>
              <p className="text-stone-600">
                Diet: <span className="font-medium">{user.diet}</span> · Allergens:{" "}
                <span className="font-medium">
                  {user.allergens.length > 0 ? user.allergens.join(", ") : "none"}
                </span>{" "}
                · Default budget: <span className="font-medium">₹{user.defaultBudget}</span>
              </p>
              <div className="pt-2">
                <Link
                  href="/profile"
                  className="text-orange-600 font-medium hover:underline"
                >
                  Edit dietary profile &amp; generate MCP token →
                </Link>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/signup"
                className="px-5 py-2.5 rounded-xl bg-orange-600 text-white font-medium hover:bg-orange-700"
              >
                Create account
              </Link>
              <Link
                href="/login"
                className="px-5 py-2.5 rounded-xl border border-stone-300 bg-white text-stone-800 font-medium hover:bg-stone-50"
              >
                Log in
              </Link>
            </div>
          )}
        </section>

        <section className="grid sm:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-stone-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Code-Enforced Safety
            </div>
            <p className="text-sm text-stone-600">
              Single-source diet &amp; allergen guard, fail-closed missing data checks,
              atomic confirmation tokens, and injection-isolated restaurant fields.
            </p>
          </div>
          <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-stone-900">
              <UtensilsCrossed className="w-4 h-4 text-orange-600" />
              Upcoming Phases
            </div>
            <p className="text-sm text-stone-600">
              Phase 2 adds Commerce API &amp; core guardrails, Phase 3 exposes{" "}
              <code className="text-xs bg-stone-100 px-1 py-0.5 rounded">/mcp</code>, and
              Phase 4 launches Genie streaming chat &amp; live order tracking.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
