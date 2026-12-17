"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Field, Input, Alert } from "@/components/ui";
import { Eye, EyeOff, ArrowRight, GraduationCap } from "lucide-react";

function useNextTarget() {
  const params = useSearchParams();
  const next = params.get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/dashboard";
  return next;
}

function BrandPanel() {
  return (
    <div className="relative hidden overflow-hidden rounded-card bg-dark p-8 text-white lg:flex lg:flex-col lg:justify-between">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(70% 55% at 15% 0%, rgba(99,102,241,0.45), transparent 70%), radial-gradient(60% 55% at 90% 100%, rgba(6,182,212,0.3), transparent 70%)",
        }}
      />
      <div className="relative">
        <span className="flex h-10 w-10 items-center justify-center rounded-[11px] bg-white/10 ring-1 ring-white/20">
          <GraduationCap className="h-5 w-5" aria-hidden />
        </span>
        <h2 className="mt-5 text-2xl font-semibold leading-snug">
          Prepare together.
          <br />
          Pass together.
        </h2>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#cbd5e1]">
          Timed CBTs, live study rooms, a shared whiteboard and an AI tutor that explains the
          reasoning — all in one workspace built for Nigerian examinations.
        </p>
      </div>
      <ul className="relative space-y-2.5 text-sm text-[#e2e8f0]">
        {[
          "Realistic CBT simulator with automatic marking",
          "Real-time rooms with shared whiteboards",
          "Topic-level analytics and study recommendations",
        ].map((t) => (
          <li key={t} className="flex items-start gap-2">
            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PasswordInput({
  id,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { id: string }) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        autoComplete={props.autoComplete}
        className="pr-10"
        {...props}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-ink-muted hover:text-ink"
        aria-label={show ? "Hide password" : "Show password"}
        tabIndex={-1}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function LoginForm() {
  const router = useRouter();
  const next = useNextTarget();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not log you in. Please try again.");
        setLoading(false);
        return;
      }
      router.replace(data.user?.onboarded === false ? "/onboarding" : next);
      router.refresh();
    } catch {
      setError("Network problem — check your connection and try again.");
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:items-center">
      <BrandPanel />
      <div className="mx-auto w-full max-w-md">
        <div className="mb-7">
          <Link href="/" className="text-sm font-medium text-ink-muted hover:text-ink">
            ← Back to home
          </Link>
          <h1 className="mt-4 text-2xl font-semibold">Welcome back</h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            Log in to continue your preparation.
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}

          <Field label="Email address" htmlFor="email">
            <Input
              id="email"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>

          <Field label="Password" htmlFor="password">
            <PasswordInput
              id="password"
              name="password"
              autoComplete="current-password"
              placeholder="••••••••"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <Button type="submit" loading={loading} className="w-full" size="lg">
            Log in
            {!loading && <ArrowRight className="h-4 w-4" aria-hidden />}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-ink-muted">
          New to StudyForge?{" "}
          <Link href={`/register?next=${encodeURIComponent(next)}`} className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const next = useNextTarget();
  const [form, setForm] = React.useState({ displayName: "", email: "", password: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === "validation" && Array.isArray(data.details)) {
          const map: Record<string, string> = {};
          for (const d of data.details) map[d.path] = d.message;
          setFieldErrors(map);
          setError("Please fix the fields below.");
        } else {
          setError(data.error ?? "Could not create your account.");
        }
        setLoading(false);
        return;
      }
      router.replace("/onboarding");
      router.refresh();
    } catch {
      setError("Network problem — check your connection and try again.");
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:items-center">
      <BrandPanel />
      <div className="mx-auto w-full max-w-md">
        <div className="mb-7">
          <Link href="/" className="text-sm font-medium text-ink-muted hover:text-ink">
            ← Back to home
          </Link>
          <h1 className="mt-4 text-2xl font-semibold">Create your account</h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            Free forever for practice. Set up in under a minute.
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}

          <Field
            label="What should we call you?"
            htmlFor="displayName"
            error={fieldErrors.displayName}
          >
            <Input
              id="displayName"
              name="displayName"
              autoComplete="name"
              placeholder="e.g. Amaka Okafor"
              required
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              aria-invalid={Boolean(fieldErrors.displayName)}
            />
          </Field>

          <Field label="Email address" htmlFor="email" error={fieldErrors.email}>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </Field>

          <Field
            label="Password"
            htmlFor="password"
            error={fieldErrors.password}
            hint="At least 8 characters, including a letter and a number."
          >
            <PasswordInput
              id="password"
              name="password"
              autoComplete="new-password"
              placeholder="••••••••"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              aria-invalid={Boolean(fieldErrors.password)}
            />
          </Field>

          <Button type="submit" loading={loading} className="w-full" size="lg">
            Create account
            {!loading && <ArrowRight className="h-4 w-4" aria-hidden />}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-ink-muted">
          Already registered?{" "}
          <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-primary hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
