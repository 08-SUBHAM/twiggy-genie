"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { SUPPORTED_CITIES } from "@/lib/cities";

const COMMON_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "fish",
];

interface Profile {
  name: string;
  email: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  address: string;
  defaultBudget: number;
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mcpToken, setMcpToken] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then(async (res) => {
        if (!res.ok) throw new Error("Unauthorized");
        return res.json();
      })
      .then((data) => setProfile(data.profile))
      .catch(() => setProfile(null))
      .finally(() => setLoading(false));
  }, []);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profile.name,
          diet: profile.diet,
          allergens: profile.allergens,
          city: profile.city,
          address: profile.address,
          defaultBudget: profile.defaultBudget,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to update profile");
        return;
      }
      setProfile(data.profile);
      setMessage("Profile saved.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  async function generateMcpToken() {
    setError(null);
    const res = await fetch("/api/profile/token", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to issue MCP token");
      return;
    }
    setMcpToken(data.token);
  }

  if (loading) {
    return <div className="max-w-2xl mx-auto p-8 text-stone-500">Loading profile...</div>;
  }

  if (!profile) {
    return (
      <div className="max-w-md mx-auto p-8 space-y-4">
        <p className="text-stone-700">Please log in to view your profile.</p>
        <Link
          href="/login"
          className="inline-block px-4 py-2 rounded-lg bg-orange-600 text-white font-medium"
        >
          Log in
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/" className="text-sm text-orange-600 font-medium hover:underline">
            ← Back to Twiggy Genie
          </Link>
          <h1 className="text-2xl font-bold mt-1">Dietary Profile &amp; MCP Token</h1>
        </div>
      </div>

      {message && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      <form
        onSubmit={saveProfile}
        className="bg-white rounded-2xl border border-stone-200 p-6 space-y-4"
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="block text-sm font-medium text-stone-700">Name</label>
            <input
              type="text"
              required
              value={profile.name}
              onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-stone-300"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-sm font-medium text-stone-700">City</label>
            <select
              value={profile.city}
              onChange={(e) => setProfile({ ...profile, city: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
            >
              {SUPPORTED_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-sm font-medium text-stone-700">Delivery Address</label>
          <input
            type="text"
            required
            value={profile.address}
            onChange={(e) => setProfile({ ...profile, address: e.target.value })}
            className="w-full px-3 py-2 rounded-lg border border-stone-300"
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="block text-sm font-medium text-stone-700">Diet</label>
            <select
              value={profile.diet}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  diet: e.target.value as Profile["diet"],
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
            >
              <option value="veg">Veg</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-Veg</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-sm font-medium text-stone-700">
              Default Budget (₹)
            </label>
            <input
              type="number"
              min={50}
              max={50000}
              value={profile.defaultBudget}
              onChange={(e) =>
                setProfile({ ...profile, defaultBudget: Number(e.target.value) || 500 })
              }
              className="w-full px-3 py-2 rounded-lg border border-stone-300"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-medium text-stone-700">Allergens</label>
          <div className="flex flex-wrap gap-2">
            {COMMON_ALLERGENS.map((item) => {
              const active = profile.allergens.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() =>
                    setProfile({
                      ...profile,
                      allergens: active
                        ? profile.allergens.filter((a) => a !== item)
                        : [...profile.allergens, item],
                    })
                  }
                  className={`px-3 py-1 rounded-full text-xs font-medium border ${
                    active
                      ? "bg-orange-600 text-white border-orange-600"
                      : "bg-stone-50 text-stone-700 border-stone-300"
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2 rounded-lg bg-orange-600 text-white font-medium hover:bg-orange-700 disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save Profile"}
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-stone-200 p-6 space-y-3">
        <h2 className="text-lg font-semibold">Personal MCP Bearer Token</h2>
        <p className="text-sm text-stone-600">
          Use this token to connect MCP Inspector, Claude Desktop, or Cursor to{" "}
          <code className="text-xs bg-stone-100 px-1 py-0.5 rounded">/mcp</code>. Only the
          hash is stored on our servers.
        </p>
        <button
          type="button"
          onClick={generateMcpToken}
          className="px-4 py-2 rounded-lg border border-stone-300 font-medium text-sm hover:bg-stone-50"
        >
          Rotate / Generate New MCP Token
        </button>
        {mcpToken && (
          <div className="p-3 rounded-lg bg-stone-900 text-stone-100 text-xs font-mono break-all">
            {mcpToken}
          </div>
        )}
      </div>
    </div>
  );
}
