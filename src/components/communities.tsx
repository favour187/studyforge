"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Button,
  Badge,
  Modal,
  Field,
  Input,
  Textarea,
  Select,
  Alert,
  EmptyState,
  Tabs,
  Avatar,
  Spinner,
} from "@/components/ui";
import { cn, relativeTime, colourFor } from "@/lib/utils";
import {
  Users,
  Plus,
  MessageSquare,
  ThumbsUp,
  ArrowRight,
  Flag,
  Pin,
  Lightbulb,
  BookOpen,
  HelpCircle,
  ChevronDown,
  Send,
} from "lucide-react";

type Community = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: string;
  colour: string;
  member_count: number;
  post_count: number;
  joined?: boolean;
  latest_post?: string | null;
  role?: string;
};

type Post = {
  id: string;
  kind: string;
  title: string;
  body: string;
  resource_url: string | null;
  pinned: boolean;
  reaction_count: number;
  created_at: string;
  author_name: string | null;
  author_avatar: string | null;
  author_id: string | null;
  reacted: boolean;
  comment_count: number;
};

const KIND_ICON = {
  discussion: MessageSquare,
  question: HelpCircle,
  resource: BookOpen,
};

/* ============================================================== list view */

export function CommunitiesClient() {
  const router = useRouter();
  const [tab, setTab] = React.useState<"discover" | "mine">("discover");
  const [all, setAll] = React.useState<Community[]>([]);
  const [mine, setMine] = React.useState<Community[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        fetch("/api/communities?scope=all").then((r) => r.json()),
        fetch("/api/communities?scope=mine").then((r) => r.json()),
      ]);
      setAll(a.communities ?? []);
      setMine(b.communities ?? []);
    } catch {
      setError("Could not load communities.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const list = tab === "mine" ? mine : all;

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Communities</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Subject groups, exam cohorts and study partners — ask, answer and share resources.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} icon={<Plus className="h-4 w-4" />}>
          Create community
        </Button>
      </div>

      {error ? (
        <div className="mt-4">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "discover", label: "Discover", count: all.length },
            { id: "mine", label: "My communities", count: mine.length },
          ]}
        />
      </div>

      {loading ? (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-32 rounded-card" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          className="mt-4"
          icon={<Users className="h-5 w-5" />}
          title={tab === "mine" ? "You haven't joined any communities" : "No communities yet"}
          description={
            tab === "mine"
              ? "Join a few below and they'll show up here with their latest discussions."
              : "Be the first — create one around your exam or favourite subject."
          }
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Create the first one
            </Button>
          }
        />
      ) : (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          {list.map((c) => (
            <Link
              key={c.id}
              href={`/communities/${c.slug}`}
              className="card card-hover group flex flex-col p-4"
            >
              <div className="flex items-start gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] text-sm font-bold text-white"
                  style={{ background: c.colour || colourFor(c.slug) }}
                  aria-hidden
                >
                  {c.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="truncate text-sm font-semibold">{c.name}</h2>
                    <Badge tone="neutral">{c.kind}</Badge>
                    {c.joined ? <Badge tone="success">Joined</Badge> : null}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {c.member_count} member{c.member_count === 1 ? "" : "s"} · {c.post_count} posts
                  </p>
                </div>
              </div>
              {c.description ? (
                <p className="mt-2.5 line-clamp-2 flex-1 text-sm leading-relaxed text-ink-muted">
                  {c.description}
                </p>
              ) : (
                <div className="flex-1" />
              )}
              {c.latest_post ? (
                <p className="mt-2 truncate border-t border-line pt-2 text-xs text-ink-muted">
                  Latest: {c.latest_post}
                </p>
              ) : null}
              <span className="mt-2 flex items-center gap-1 text-xs font-medium text-primary">
                Open
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </span>
            </Link>
          ))}
        </div>
      )}

      <CreateCommunityModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(slug) => router.push(`/communities/${slug}`)}
      />
    </div>
  );
}

function CreateCommunityModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (slug: string) => void;
}) {
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [kind, setKind] = React.useState("general");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setKind("general");
      setError(null);
    }
  }, [open]);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/communities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description: description || undefined, kind }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not create the community.");
        setLoading(false);
        return;
      }
      onCreated(data.community.slug);
    } catch {
      setError("Network problem — try again.");
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a community"
      description="Bring students together around an exam, subject or goal."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} disabled={name.trim().length < 3}>
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}
        <Field label="Name" htmlFor="c-name">
          <Input
            id="c-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Chemistry Ace"
            maxLength={60}
          />
        </Field>
        <Field label="Description" htmlFor="c-desc">
          <Textarea
            id="c-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this community about?"
            rows={3}
            maxLength={400}
          />
        </Field>
        <Field label="Type" htmlFor="c-kind">
          <Select id="c-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="general">General</option>
            <option value="exam">Exam-based</option>
            <option value="subject">Subject-based</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

/* =========================================================== detail view */

export function CommunityDetail({ slug, currentUserId }: { slug: string; currentUserId: string }) {
  const [community, setCommunity] = React.useState<Community | null>(null);
  const [posts, setPosts] = React.useState<Post[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<"latest" | "top">("latest");
  const [postOpen, setPostOpen] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/communities/${slug}?sort=${sort}`);
      if (!res.ok) throw new Error();
      const d = await res.json();
      setCommunity(d.community);
      setPosts(d.posts ?? []);
    } catch {
      setError("Could not load this community.");
    } finally {
      setLoading(false);
    }
  }, [slug, sort]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const [joinError, setJoinError] = React.useState<string | null>(null);

  async function toggleJoin() {
    if (!community) return;
    setJoinError(null);
    try {
      const res = await fetch("/api/communities/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ communityId: community.id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setJoinError(d.error ?? "Could not update your membership.");
        return;
      }
      await load();
    } catch {
      setJoinError("Network problem — try again.");
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <Spinner label="Loading community…" />
      </div>
    );
  }

  if (error || !community) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <Alert onDismiss={() => setError(null)}>{error ?? "Not found."}</Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/communities" className="text-sm font-medium text-ink-muted hover:text-ink">
        ← Communities
      </Link>

      <div className="mt-4 rounded-card border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start gap-4">
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-bold text-white"
            style={{ background: community.colour || colourFor(community.slug) }}
            aria-hidden
          >
            {community.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-[12rem] flex-1 basis-[12rem]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{community.name}</h1>
              <Badge tone="neutral">{community.kind}</Badge>
              {community.joined ? <Badge tone="success">Member</Badge> : null}
            </div>
            {community.description ? (
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{community.description}</p>
            ) : null}
            <p className="mt-2 text-xs text-ink-muted">
              {community.member_count} members · {community.post_count} posts
            </p>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {community.role === "owner" ? (
              <Badge tone="primary">You own this</Badge>
            ) : (
              <Button
                variant={community.joined ? "secondary" : "primary"}
                size="sm"
                onClick={toggleJoin}
              >
                {community.joined ? "Leave" : "Join"}
              </Button>
            )}
            <Button size="sm" onClick={() => setPostOpen(true)} disabled={!community.joined}>
              <Plus className="h-4 w-4" aria-hidden />
              New post
            </Button>
          </div>
        </div>
      </div>

      {joinError ? (
        <div className="mt-4">
          <Alert onDismiss={() => setJoinError(null)}>{joinError}</Alert>
        </div>
      ) : null}

      <div className="mt-5 flex items-center justify-between">
        <Tabs
          value={sort}
          onChange={setSort}
          tabs={[
            { id: "latest", label: "Latest" },
            { id: "top", label: "Top" },
          ]}
        />
        <span className="text-xs text-ink-muted">{posts.length} shown</span>
      </div>

      {!community.joined ? (
        <div className="mt-4">
          <Alert tone="info">
            Join this community to post, comment and react.
          </Alert>
        </div>
      ) : null}

      {posts.length === 0 ? (
        <EmptyState
          className="mt-4"
          icon={<MessageSquare className="h-5 w-5" />}
          title="No posts yet"
          description="Start the first discussion — a question, a resource, or a study tip."
          action={
            community.joined ? (
              <Button size="sm" onClick={() => setPostOpen(true)}>
                Write the first post
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="mt-4 space-y-3">
          {posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              canReact={Boolean(community.joined)}
              currentUserId={currentUserId}
              onReact={async () => {
                const res = await fetch(`/api/posts/${p.id}/react`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ reaction: "like" }),
                });
                if (res.ok) {
                  const d = await res.json();
                  setPosts((prev) =>
                    prev.map((x) =>
                      x.id === p.id
                        ? {
                            ...x,
                            reacted: d.reacted,
                            reaction_count: x.reaction_count + (d.reacted ? 1 : -1),
                          }
                        : x,
                    ),
                  );
                }
              }}
            />
          ))}
        </ul>
      )}

      <NewPostModal
        open={postOpen}
        onClose={() => setPostOpen(false)}
        communityId={community.id}
        onCreated={() => {
          setPostOpen(false);
          void load();
        }}
      />
    </div>
  );
}

function PostCard({
  post: p,
  canReact,
  currentUserId,
  onReact,
}: {
  post: Post;
  canReact: boolean;
  currentUserId: string;
  onReact: () => Promise<void>;
}) {
  const [open, setOpen] = React.useState(false);
  const [comments, setComments] = React.useState<
    { id: string; body: string; created_at: string; author_name: string | null; author_avatar: string | null }[]
  >([]);
  const [loadingComments, setLoadingComments] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [reported, setReported] = React.useState(false);
  const Icon = KIND_ICON[p.kind as keyof typeof KIND_ICON] ?? MessageSquare;

  async function toggleComments() {
    const next = !open;
    setOpen(next);
    if (next && comments.length === 0 && !loadingComments) {
      setLoadingComments(true);
      try {
        const res = await fetch(`/api/posts/${p.id}/comments`);
        const d = await res.json();
        setComments(d.comments ?? []);
      } catch {
        /* ignore */
      } finally {
        setLoadingComments(false);
      }
    }
  }

  async function addComment() {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/posts/${p.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setComments((c) => [
          ...c,
          {
            id: d.commentId,
            body,
            created_at: new Date().toISOString(),
            author_name: "You",
            author_avatar: null,
          },
        ]);
        setDraft("");
      }
    } finally {
      setBusy(false);
    }
  }

  async function report() {
    if (reported) return;
    try {
      await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType: "post", targetId: p.id, reason: "Inappropriate content" }),
      });
      setReported(true);
    } catch {
      /* ignore */
    }
  }

  return (
    <li id={p.id} className="card overflow-hidden">
      <div className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          {p.pinned ? (
            <Badge tone="primary">
              <Pin className="h-3 w-3" aria-hidden />
              Pinned
            </Badge>
          ) : null}
          <Badge tone={p.kind === "question" ? "warning" : p.kind === "resource" ? "accent" : "neutral"}>
            <Icon className="h-3 w-3" aria-hidden />
            {p.kind}
          </Badge>
          <span className="ml-auto text-[0.6875rem] text-ink-muted">{relativeTime(p.created_at)}</span>
        </div>

        <h2 className="mt-2.5 text-[0.9375rem] font-semibold leading-snug">{p.title}</h2>
        <p className="prose-lite mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink-muted">
          {p.body.length > 420 && !open ? `${p.body.slice(0, 420)}…` : p.body}
        </p>

        {p.resource_url ? (
          <a
            href={p.resource_url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden />
            Open resource
          </a>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-3">
          <span className="flex items-center gap-1.5 pr-2 text-[0.6875rem] text-ink-muted">
            <Avatar name={p.author_name ?? "?"} src={p.author_avatar} size={22} />
            {p.author_name ?? "Unknown"}
          </span>

          <button
            type="button"
            onClick={onReact}
            disabled={!canReact}
            aria-pressed={p.reacted}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
              p.reacted ? "bg-primary-soft text-primary" : "text-ink-muted hover:bg-canvas",
              !canReact && "cursor-not-allowed opacity-50",
            )}
          >
            <ThumbsUp className="h-3.5 w-3.5" aria-hidden />
            {p.reaction_count}
          </button>

          <button
            type="button"
            onClick={toggleComments}
            aria-expanded={open}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-canvas"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden />
            {p.comment_count || comments.length} replies
            <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} aria-hidden />
          </button>

          <button
            type="button"
            onClick={report}
            disabled={reported}
            title="Report this post"
            className={cn(
              "ml-auto flex items-center gap-1 rounded-lg px-2 py-1.5 text-[0.6875rem]",
              reported ? "text-success" : "text-ink-faint hover:text-danger",
            )}
          >
            <Flag className="h-3 w-3" aria-hidden />
            {reported ? "Reported" : "Report"}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-line bg-canvas px-4 py-3.5">
          {loadingComments ? (
            <Spinner label="Loading replies…" />
          ) : comments.length === 0 ? (
            <p className="py-2 text-sm text-ink-muted">No replies yet — start the thread.</p>
          ) : (
            <ul className="space-y-3">
              {comments.map((c) => (
                <li key={c.id} className="flex gap-2.5">
                  <Avatar name={c.author_name ?? "?"} src={c.author_avatar} size={26} className="mt-0.5" />
                  <div className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2">
                    <p className="text-[0.6875rem] font-medium text-ink-muted">
                      {c.author_name ?? "Unknown"} · {relativeTime(c.created_at)}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed">{c.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {canReact ? (
            <div className="mt-3 flex items-end gap-2">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void addComment();
                  }
                }}
                rows={1}
                maxLength={4000}
                placeholder="Write a reply…"
                aria-label="Write a reply"
                className="field min-h-[40px] flex-1 resize-none py-2 text-sm"
              />
              <Button size="sm" onClick={addComment} loading={busy} disabled={!draft.trim()}>
                <Send className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </li>
  );
}

function NewPostModal({
  open,
  onClose,
  communityId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  communityId: string;
  onCreated: () => void;
}) {
  const [kind, setKind] = React.useState("discussion");
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [resourceUrl, setResourceUrl] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setKind("discussion");
      setTitle("");
      setBody("");
      setResourceUrl("");
      setError(null);
    }
  }, [open]);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const finalRes = await fetch(`/api/communities/${communityId}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          communityId,
          kind,
          title,
          body,
          resourceUrl: resourceUrl || undefined,
        }),
      });

      const data = await finalRes.json().catch(() => ({}));
      if (!finalRes.ok) {
        setError(data.error ?? "Could not publish the post.");
        setLoading(false);
        return;
      }
      onCreated();
    } catch {
      setError("Network problem — try again.");
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New post"
      description="Share a question, a resource, or something you learned."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} disabled={title.trim().length < 4 || body.trim().length < 4}>
            Publish
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}
        <Field label="Type" htmlFor="p-kind">
          <Select id="p-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="discussion">Discussion</option>
            <option value="question">Question</option>
            <option value="resource">Resource</option>
          </Select>
        </Field>
        <Field label="Title" htmlFor="p-title">
          <Input
            id="p-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Give your post a clear title"
            maxLength={160}
          />
        </Field>
        <Field label="Body" htmlFor="p-body">
          <Textarea
            id="p-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={6}
            maxLength={8000}
            placeholder="Write as much detail as needed…"
          />
        </Field>
        {kind === "resource" ? (
          <Field label="Resource link (optional)" htmlFor="p-url">
            <Input
              id="p-url"
              value={resourceUrl}
              onChange={(e) => setResourceUrl(e.target.value)}
              placeholder="https://…"
              type="url"
            />
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}
