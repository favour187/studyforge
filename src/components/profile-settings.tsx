"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Button, ButtonLink,
  Badge,
  Alert,
  Field,
  Input,
  Textarea,
  Select,
  Avatar,
  Spinner,
  Modal,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  Camera,
  Save,
  Target,
  Clock,
  Flame,
  BookOpen,
  Bookmark,
  Users,
  Trophy,
  Shield,
  LogOut,
  KeyRound,
  Globe,
} from "lucide-react";

/* =============================================================== profile */

type ProfileData = {
  email: string;
  role: string;
  profile: {
    displayName: string;
    avatarUrl: string | null;
    bio: string | null;
    examTrack: string | null;
    examIds?: string[];
    exams?: { id: string; slug: string; name: string; board: string; colour: string }[];
    academicLevel: string | null;
    goals: string[];
    streakDays: number;
    locale: string;
    timezone: string;
    memberSince: string;
  } | null;
  stats: {
    attempts: number;
    answered: number;
    correct: number;
    accuracy: number;
    avgPercent: number;
    focusMinutes: number;
    experience: number;
    bookmarks: number;
    rooms: number;
  };
};

const LEVELS = ["JSS1", "JSS2", "JSS3", "SS1", "SS2", "SS3", "Graduate", "Other"];

export function ProfileClient() {
  const router = useRouter();
  const [data, setData] = React.useState<ProfileData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const [displayName, setDisplayName] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [avatarUrl, setAvatarUrl] = React.useState("");
  const [examTrack, setExamTrack] = React.useState("");
  const [examIds, setExamIds] = React.useState<string[]>([]);
  const [allExams, setAllExams] = React.useState<{ id: string; name: string; board: string; colour: string }[]>([]);
  const [academicLevel, setAcademicLevel] = React.useState("");
  const [goals, setGoals] = React.useState<string[]>([]);
  const [goalDraft, setGoalDraft] = React.useState("");

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/profile");
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        setData(d);
        const p = d.profile;
        setDisplayName(p?.displayName ?? "");
        setBio(p?.bio ?? "");
        setAvatarUrl(p?.avatarUrl ?? "");
        setExamTrack(p?.examTrack ?? "");
        setExamIds(p?.examIds ?? []);
        setAcademicLevel(p?.academicLevel ?? "");
        fetch("/api/exams")
          .then((r) => r.json())
          .then((d) => setAllExams(d.exams ?? []))
          .catch(() => {});
        setGoals(p?.goals ?? []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load your profile.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function save() {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          bio: bio || null,
          avatarUrl: avatarUrl || null,
          examTrack: examTrack || null,
          ...(examIds.length > 0 ? { examIds } : {}),
          academicLevel: academicLevel || null,
          goals,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error ?? "Could not save your profile.");
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setError("Network problem — try again.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <Spinner label="Loading profile…" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <Alert onDismiss={() => setError(null)}>{error ?? "Not found."}</Alert>
      </div>
    );
  }

  const s = data.stats;
  const streakDays = data.profile?.streakDays ?? 0;
  const level =
    s.experience >= 2000 ? "Expert" : s.experience >= 800 ? "Advanced" : s.experience >= 250 ? "Rising" : "Beginner";

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold">Your profile</h1>
      <p className="mt-1 text-sm text-ink-muted">How you appear across rooms, communities and the tutor.</p>

      {error ? (
        <div className="mt-4">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}
      {saved ? (
        <div className="mt-4">
          <Alert tone="success">Profile saved.</Alert>
        </div>
      ) : null}

      {/* header card */}
      <div className="mt-5 overflow-hidden rounded-card border border-line bg-surface">
        <div className="h-20 bg-gradient-to-r from-primary to-accent" aria-hidden />
        <div className="flex flex-wrap items-end gap-4 px-5 pb-5">
          <div className="-mt-9 rounded-full border-4 border-surface">
            <Avatar name={displayName || data.email} src={avatarUrl || null} size={72} />
          </div>
          <div className="min-w-0 flex-1 pb-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-lg font-semibold">{displayName || "Unnamed"}</h2>
              <Badge tone="primary">
                <Trophy className="h-3 w-3" aria-hidden />
                {level}
              </Badge>
              {(data.profile?.exams?.length
                ? data.profile.exams.map((e) => e.name)
                : data.profile?.examTrack
                  ? [data.profile.examTrack]
                  : []
              ).map((name) => (
                <Badge key={name} tone="accent">
                  {name}
                </Badge>
              ))}
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              {data.email} · joined{" "}
              {data.profile?.memberSince
                ? new Date(data.profile.memberSince).toLocaleDateString()
                : "recently"}
              {streakDays > 0 ? ` · ${streakDays}-day streak` : ""}
            </p>
          </div>
          <div className="flex gap-2 pb-1">
            <Button variant="secondary" size="sm" onClick={() => void save()} loading={saving}>
              <Save className="h-4 w-4" />
              Save
            </Button>
          </div>
        </div>
      </div>

      {/* stats */}
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
        <StatTile icon={<Target className="h-4 w-4 text-primary" />} label="Accuracy" value={`${Math.round(s.accuracy * 100)}%`} sub={`${s.answered} answered · all time`} />
        <StatTile icon={<BookOpen className="h-4 w-4 text-accent" />} label="Attempts" value={String(s.attempts)} sub={`${Math.round(s.avgPercent)}% avg`} />
        <StatTile icon={<Clock className="h-4 w-4 text-success" />} label="Focus" value={`${Math.round(s.focusMinutes / 60)}h`} sub={`${s.experience} XP`} />
        <StatTile icon={<Bookmark className="h-4 w-4 text-warning" />} label="Bookmarks" value={String(s.bookmarks)} sub="saved questions" />
        <StatTile icon={<Users className="h-4 w-4 text-primary" />} label="Rooms" value={String(s.rooms)} sub="joined" />
        <StatTile icon={<Flame className="h-4 w-4 text-danger" />} label="Streak" value={`${streakDays}d`} sub="consecutive days" />
      </div>

      {/* edit form */}
      <div className="mt-6 rounded-card border border-line bg-surface p-5">
        <h3 className="text-sm font-semibold">Edit details</h3>
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field label="Display name" htmlFor="pf-name">
              <Input id="pf-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={60} />
            </Field>
            <Field label="Profile image URL" htmlFor="pf-avatar">
              <Input
                id="pf-avatar"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://…"
                type="url"
              />
            </Field>
          </div>

          <Field label="Bio" htmlFor="pf-bio" hint="Shown on your community posts">
            <Textarea
              id="pf-bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={3}
              maxLength={400}
              placeholder="A line about what you're preparing for…"
            />
          </Field>

          <Field
            label="Exams you're preparing for"
            hint="Pick one or several — your practice sets draw from all of them"
          >
            {allExams.length === 0 ? (
              <p className="text-sm text-ink-muted">Loading examinations…</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {allExams.map((e) => {
                  const active = examIds.includes(e.id);
                  return (
                    <button
                      key={e.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setExamIds((prev) =>
                          prev.includes(e.id) ? prev.filter((x) => x !== e.id) : [...prev, e.id],
                        )
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-all",
                        active
                          ? "border-primary bg-primary text-white"
                          : "border-line-strong bg-surface text-ink-muted hover:text-ink",
                      )}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: active ? "#fff" : e.colour }}
                        aria-hidden
                      />
                      {e.name}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="mt-2 text-xs text-ink-muted">
              {examIds.length} selected{examIds.length === 0 ? " · choose at least one to keep your track in sync" : ""}
            </p>
          </Field>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field label="Academic level" htmlFor="pf-level">
              <Select id="pf-level" value={academicLevel} onChange={(e) => setAcademicLevel(e.target.value)}>
                <option value="">Not set</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Goals" htmlFor="pf-goals" hint="Press Enter to add">
            <div className="flex gap-2">
              <Input
                id="pf-goals"
                value={goalDraft}
                onChange={(e) => setGoalDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const v = goalDraft.trim();
                    if (v && !goals.includes(v) && goals.length < 10) {
                      setGoals([...goals, v]);
                      setGoalDraft("");
                    }
                  }
                }}
                placeholder="e.g. Score 300+ in JAMB"
                maxLength={120}
              />
              <Button
                variant="secondary"
                onClick={() => {
                  const v = goalDraft.trim();
                  if (v && !goals.includes(v) && goals.length < 10) {
                    setGoals([...goals, v]);
                    setGoalDraft("");
                  }
                }}
              >
                Add
              </Button>
            </div>
          </Field>

          {goals.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {goals.map((g) => (
                <li key={g}>
                  <button
                    type="button"
                    onClick={() => setGoals(goals.filter((x) => x !== g))}
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-medium text-primary hover:bg-primary/15"
                    aria-label={`Remove goal ${g}`}
                  >
                    {g}
                    <span aria-hidden>×</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="secondary" onClick={() => router.push("/settings")}>
              <Shield className="h-4 w-4" />
              Account settings
            </Button>
            <Button onClick={save} loading={saving}>
              <Save className="h-4 w-4" />
              Save changes
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatTile({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
        {icon}
        {label}
      </div>
      <p className="mt-1.5 text-xl font-semibold">{value}</p>
      <p className="text-[0.6875rem] text-ink-muted">{sub}</p>
    </div>
  );
}

/* ============================================================== settings */

type SettingsData = {
  email: string;
  role: string;
  locale: string;
  timezone: string;
  displayName: string;
};

const TIMEZONES = [
  "Africa/Lagos",
  "Africa/Accra",
  "Africa/Nairobi",
  "Africa/Johannesburg",
  "Africa/Khartoum",
  "Europe/London",
  "America/New_York",
  "Asia/Dubai",
  "UTC",
];

export function SettingsClient() {
  const router = useRouter();
  const [data, setData] = React.useState<SettingsData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const [locale, setLocale] = React.useState("en-NG");
  const [timezone, setTimezone] = React.useState("Africa/Lagos");
  const [emailNotify, setEmailNotify] = React.useState(true);
  const [pushOn, setPushOn] = React.useState(false);
  const [pushBusy, setPushBusy] = React.useState(false);
  const [pushError, setPushError] = React.useState<string | null>(null);
  const [pushSaved, setPushSaved] = React.useState(false);

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [pwError, setPwError] = React.useState<string | null>(null);
  const [pwSaved, setPwSaved] = React.useState(false);
  const [pwSaving, setPwSaving] = React.useState(false);
  const [logoutOpen, setLogoutOpen] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/settings");
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        setData(d);
        setLocale(d.locale);
        setTimezone(d.timezone);
        setEmailNotify(d.emailNotify !== false);
        setPushOn(d.pushOn === true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load settings.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function savePrefs() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale, timezone, emailNotify }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error ?? "Could not save settings.");
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setError("Network problem — try again.");
    } finally {
      setSaving(false);
    }
  }

  async function enablePush() {
    setPushBusy(true);
    setPushError(null);
    setPushSaved(false);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setPushError("This browser can't receive notifications. Chrome or Edge on Android, Windows or Mac works best.");
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setPushError("Notifications are blocked for this site — allow them in your browser settings, then try again.");
        return;
      }
      const keyRes = await fetch("/api/push/key");
      const keyData = (await keyRes.json().catch(() => ({}))) as { publicKey?: string };
      if (!keyData.publicKey) {
        setPushError("Phone notifications aren't set up on the server yet — try again later.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const padding = "=".repeat((4 - (keyData.publicKey.length % 4)) % 4);
      const b64 = (keyData.publicKey + padding).replace(/-/g, "+").replace(/_/g, "/");
      const raw = atob(b64);
      const applicationServerKey = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) applicationServerKey[i] = raw.charCodeAt(i);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const j = sub.toJSON();
      if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) throw new Error("bad subscription");
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }),
      });
      if (!res.ok) {
        setPushError("Could not register this phone — try again.");
        return;
      }
      setPushOn(true);
      setPushSaved(true);
      setTimeout(() => setPushSaved(false), 3000);
    } catch {
      setPushError("Enabling notifications failed — reload the page and try once more.");
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    setPushBusy(true);
    setPushError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => undefined);
        await sub.unsubscribe().catch(() => undefined);
      }
      setPushOn(false);
    } catch {
      setPushError("Could not turn notifications off — try again.");
    } finally {
      setPushBusy(false);
    }
  }

  async function changePassword() {
    setPwSaving(true);
    setPwError(null);
    setPwSaved(false);
    if (newPassword !== confirmPassword) {
      setPwError("New passwords do not match.");
      setPwSaving(false);
      return;
    }
    if (newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      setPwSaving(false);
      return;
    }
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPwError(d.error ?? "Could not change the password.");
        return;
      }
      setPwSaved(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setTimeout(() => setPwSaved(false), 3000);
    } catch {
      setPwError("Network problem — try again.");
    } finally {
      setPwSaving(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    router.push("/");
    router.refresh();
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <Spinner label="Loading settings…" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <p className="mt-1 text-sm text-ink-muted">Account, preferences and security.</p>

      {error ? (
        <div className="mt-4">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}

      {/* account */}
      <section className="mt-5 rounded-card border border-line bg-surface p-5">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Shield className="h-4 w-4 text-primary" aria-hidden />
          Account
        </h2>
        <dl className="mt-3 divide-y divide-line">
          <Row label="Email" value={data?.email ?? "—"} />
          <Row label="Display name" value={data?.displayName || "—"} />
          <Row
            label="Role"
            value={
              <Badge tone={data?.role === "admin" ? "danger" : data?.role === "moderator" ? "warning" : "neutral"}>
                {data?.role ?? "student"}
              </Badge>
            }
          />
        </dl>
        <div className="mt-4">
          <ButtonLink href="/profile" variant="secondary" size="sm" icon={<Camera className="h-4 w-4" />}>
            Edit profile
          </ButtonLink>
        </div>
      </section>

      {/* preferences */}
      <section className="mt-4 rounded-card border border-line bg-surface p-5">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Globe className="h-4 w-4 text-accent" aria-hidden />
          Preferences
        </h2>
        {saved ? (
          <div className="mt-3">
            <Alert tone="success">Preferences saved.</Alert>
          </div>
        ) : null}
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          <Field label="Language" htmlFor="st-locale">
            <Select id="st-locale" value={locale} onChange={(e) => setLocale(e.target.value)}>
              <option value="en-NG">English (Nigeria)</option>
              <option value="en">English</option>
              <option value="fr">French</option>
              <option value="yo">Yoruba</option>
              <option value="ha">Hausa</option>
              <option value="ig">Igbo</option>
            </Select>
          </Field>
          <Field label="Time zone" htmlFor="st-tz">
            <Select id="st-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-card border border-line bg-canvas p-3.5">
          <input
            type="checkbox"
            checked={emailNotify}
            onChange={(e) => setEmailNotify(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#4338CA]"
            aria-label="Email me a daily study digest"
          />
          <span>
            <span className="block text-sm font-medium">Email me a daily study digest</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
              One email a day (around 4pm): today&apos;s tasks, overdue work, and anything
              important you haven&apos;t read. The in-app notification always stays on.
            </span>
          </span>
        </label>
        {pushError ? (
          <div className="mt-3">
            <Alert onDismiss={() => setPushError(null)}>{pushError}</Alert>
          </div>
        ) : null}
        {pushSaved ? (
          <div className="mt-3">
            <Alert tone="success">This phone will now get StudyForge notifications.</Alert>
          </div>
        ) : null}
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-card border border-line bg-canvas p-3.5">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Phone notifications</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
              {pushOn
                ? "This device gets notifications — the daily digest, results, replies. Tap one and it opens straight to the task."
                : "Get the daily digest, results and replies on this phone — tap a notification to jump straight to it. Works in Chrome or Edge on Android, Windows and Mac; on iPhone, install the app to your home screen first."}
            </span>
          </span>
          <Button
            size="sm"
            variant={pushOn ? "secondary" : "primary"}
            onClick={pushOn ? disablePush : enablePush}
            loading={pushBusy}
          >
            {pushOn ? "Turn off" : "Enable"}
          </Button>
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={savePrefs} loading={saving}>
            <Save className="h-4 w-4" />
            Save preferences
          </Button>
        </div>
      </section>

      {/* password */}
      <section className="mt-4 rounded-card border border-line bg-surface p-5">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <KeyRound className="h-4 w-4 text-warning" aria-hidden />
          Change password
        </h2>
        {pwError ? (
          <div className="mt-3">
            <Alert onDismiss={() => setPwError(null)}>{pwError}</Alert>
          </div>
        ) : null}
        {pwSaved ? (
          <div className="mt-3">
            <Alert tone="success">Password updated — other sessions were signed out.</Alert>
          </div>
        ) : null}
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-3">
          <Field label="Current password" htmlFor="pw-cur">
            <Input
              id="pw-cur"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
          <Field label="New password" htmlFor="pw-new">
            <Input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
          <Field label="Confirm new" htmlFor="pw-conf">
            <Input
              id="pw-conf"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </Field>
        </div>
        <div className="mt-4 flex justify-end">
          <Button
            onClick={changePassword}
            loading={pwSaving}
            disabled={!currentPassword || !newPassword || !confirmPassword}
          >
            Update password
          </Button>
        </div>
      </section>

      {/* danger zone */}
      <section className="mt-4 rounded-card border border-danger/30 bg-danger/5 p-5">
        <h2 className="text-sm font-semibold text-danger">Sign out</h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted">
          Ends this session on this device. Your data stays on your account.
        </p>
        <div className="mt-3">
          <Button variant="secondary" onClick={() => setLogoutOpen(true)} icon={<LogOut className="h-4 w-4" />}>
            Sign out
          </Button>
        </div>
      </section>

      <Modal
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        title="Sign out of StudyForge?"
        description="You can sign back in anytime with your email and password."
        footer={
          <>
            <Button variant="ghost" onClick={() => setLogoutOpen(false)}>
              Stay signed in
            </Button>
            <Button variant="danger" onClick={logout}>
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </>
        }
      >
        <p className={cn("text-sm text-ink-muted")}>
          Any focus timer running will be saved to your session history.
        </p>
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
