"use client";

/**
 * Design-system primitives. Every screen composes from these so the
 * product stays visually consistent (indigo / violet / cyan, restrained depth).
 */
import * as React from "react";
import Link from "next/link";
import { cn, initials, colourFor } from "@/lib/utils";
import { X, Loader2, Inbox } from "lucide-react";

/* ------------------------------------------------------------------ Button */

type ButtonVariant = "primary" | "secondary" | "ghost" | "accent" | "danger";
type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

const variantClass: Record<ButtonVariant, string> = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  ghost: "btn-ghost",
  accent: "btn-accent",
  danger: "btn-danger",
};
const sizeClass: Record<ButtonSize, string> = { sm: "btn-sm", md: "", lg: "btn-lg" };

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", loading, icon, children, disabled, ...props }, ref) => (
    <button
      ref={ref}
      className={cn("btn", variantClass[variant], sizeClass[size], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  ),
);
Button.displayName = "Button";

export const ButtonLink = React.forwardRef<
  HTMLAnchorElement,
  React.ComponentPropsWithoutRef<typeof Link> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    icon?: React.ReactNode;
  }
>(({ className, variant = "primary", size = "md", icon, children, ...props }, ref) => (
  <Link ref={ref} className={cn("btn", variantClass[variant], sizeClass[size], className)} {...props}>
    {icon}
    {children}
  </Link>
));
ButtonLink.displayName = "ButtonLink";

/* -------------------------------------------------------------------- Card */

export function Card({
  className,
  hover,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { hover?: boolean }) {
  return <div className={cn("card", hover && "card-hover", className)} {...props} />;
}

export function CardHeader({
  className,
  title,
  description,
  action,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 pt-5 pb-3", className)} {...props}>
      <div className="min-w-0">
        <h3 className="text-[0.9375rem] font-semibold">{title}</h3>
        {description ? (
          <p className="mt-0.5 text-sm text-ink-muted">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function CardBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 pb-5", className)} {...props} />;
}

/* ------------------------------------------------------------------- Field */

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn("field", className)} {...props} />,
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn("field min-h-24 resize-y", className)} {...props} />
));
Textarea.displayName = "Textarea";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select ref={ref} className={cn("field appearance-none pr-8", className)} {...props}>
    {children}
  </select>
));
Select.displayName = "Select";

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  error?: string | null;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-muted">{hint}</p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Badge */

export type BadgeTone = "primary" | "secondary" | "accent" | "success" | "warning" | "danger" | "neutral";

const badgeTones: Record<BadgeTone, string> = {
  primary: "bg-primary-soft text-primary border-primary/15",
  secondary: "bg-secondary-soft text-secondary border-secondary/15",
  accent: "bg-accent-soft text-[#0e7490] border-accent/20",
  success: "bg-success-soft text-success border-success/20",
  warning: "bg-warning-soft text-warning border-warning/20",
  danger: "bg-danger-soft text-danger border-danger/20",
  neutral: "bg-canvas text-ink-muted border-line",
};

export function Badge({
  tone = "neutral",
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={cn("badge", badgeTones[tone], className)} {...props} />;
}

/* ----------------------------------------------------------------- Avatar */

export function Avatar({
  name,
  src,
  size = 36,
  ring,
  className,
}: {
  name: string;
  src?: string | null;
  size?: number;
  ring?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = React.useState(false);
  const showImg = src && !failed;
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full",
        ring && "ring-2 ring-surface",
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden={!showImg}
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={name}
          width={size}
          height={size}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
          loading="lazy"
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center font-semibold text-white"
          style={{
            background: colourFor(name || "?"),
            fontSize: Math.max(10, Math.round(size * 0.38)),
          }}
        >
          {initials(name || "?")}
        </span>
      )}
    </span>
  );
}

/* ----------------------------------------------------------------- States */

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-ink-muted", className)}>
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {label ? <span className="text-sm">{label}</span> : null}
      <span className="sr-only">{label ?? "Loading"}</span>
    </span>
  );
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("skeleton", className)} {...props} />;
}


/**
 * Renders question text that may contain a few trusted inline tags.
 *
 * Past-paper sources mark the letter a pronunciation question is about with
 * `<u>` and set foreign words in `<i>`; React escapes raw HTML, so students
 * would otherwise see the literal markup. Anything that is not on the
 * whitelist — including a bare `<` in `x < 360°` — is passed through as
 * plain text, so maths stems are untouched.
 */
const RICH_TAG = /<(u|i|em)>([\s\S]*?)<\/\1>|<br\s*\/?>/gi;

function parseRich(input: string, depth = 0): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  if (depth > 4) return [input];
  let last = 0;
  let key = 0;
  RICH_TAG.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RICH_TAG.exec(input)) !== null) {
    if (m.index > last) nodes.push(<React.Fragment key={key++}>{input.slice(last, m.index)}</React.Fragment>);
    if (m[1] === undefined) {
      nodes.push(<br key={key++} />);
    } else {
      const inner = parseRich(m[2] ?? "", depth + 1);
      const tag = m[1].toLowerCase();
      nodes.push(
        tag === "u" ? (
          <u key={key++}>{inner}</u>
        ) : tag === "i" ? (
          <i key={key++}>{inner}</i>
        ) : (
          <em key={key++}>{inner}</em>
        ),
      );
    }
    last = m.index + m[0].length;
  }
  if (last < input.length) nodes.push(<React.Fragment key={key++}>{input.slice(last)}</React.Fragment>);
  return nodes;
}

export function RichText({ text, className }: { text: string; className?: string }) {
  if (!text) return null;
  return <span className={className}>{parseRich(text)}</span>;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center",
        className,
      )}
    >
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-primary-soft text-primary">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden />}
      </span>
      <h3 className="text-[0.9375rem] font-semibold">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-sm text-sm text-ink-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Alert({
  tone = "danger",
  title,
  children,
  className,
  onDismiss,
}: {
  tone?: "danger" | "warning" | "success" | "info";
  title?: string;
  children: React.ReactNode;
  className?: string;
  onDismiss?: () => void;
}) {
  const tones = {
    danger: "border-danger/25 bg-danger-soft text-danger",
    warning: "border-warning/25 bg-warning-soft text-warning",
    success: "border-success/25 bg-success-soft text-success",
    info: "border-accent/25 bg-accent-soft text-[#0e7490]",
  } as const;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-2.5 rounded-control border px-3.5 py-3 text-sm", tones[tone], className)}
    >
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={cn(title && "mt-0.5", "text-ink")}>{children}</div>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 rounded p-0.5 hover:bg-black/5"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Modal */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const ref = React.useRef<HTMLDialogElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  const sizes = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" };

  return (
    <dialog
      ref={ref}
      className={cn(
        "m-auto w-[calc(100vw-2rem)] rounded-card border border-line bg-surface p-0 shadow-pop backdrop:bg-dark/45 backdrop:backdrop-blur-[2px]",
        sizes[size],
      )}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {description ? <p className="mt-0.5 text-sm text-ink-muted">{description}</p> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mr-1 rounded-lg p-1.5 text-ink-muted hover:bg-canvas hover:text-ink"
          aria-label="Close dialog"
        >
          <X className="h-4.5 w-4.5" />
        </button>
      </div>
      <div className="max-h-[65vh] overflow-y-auto px-5 py-4 scroll-thin">{children}</div>
      {footer ? (
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          {footer}
        </div>
      ) : null}
    </dialog>
  );
}

/* ------------------------------------------------------------------- Tabs */

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
  size = "md",
}: {
  tabs: { id: T; label: React.ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex items-center gap-1 rounded-control border border-line bg-canvas p-1",
        className,
      )}
    >
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cn(
              "rounded-[7px] font-medium transition-colors",
              size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm",
              active
                ? "bg-surface text-ink shadow-card"
                : "text-ink-muted hover:text-ink",
            )}
          >
            {t.label}
            {typeof t.count === "number" ? (
              <span className={cn("ml-1.5 text-[0.6875rem]", active ? "text-primary" : "text-ink-faint")}>
                {t.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------- Progress */

export function ProgressBar({
  value,
  tone = "primary",
  className,
  label,
}: {
  value: number;
  tone?: "primary" | "accent" | "success" | "warning" | "danger";
  className?: string;
  label?: string;
}) {
  const clamp = Math.max(0, Math.min(100, value));
  const colors = {
    primary: "bg-primary",
    accent: "bg-secondary",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
  };
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-line", className)}
      role="progressbar"
      aria-valuenow={Math.round(clamp)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? "Progress"}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-out", colors[tone])}
        style={{ width: `${clamp}%` }}
      />
    </div>
  );
}

/* -------------------------------------------------------------- Stat tile */

export function Stat({
  label,
  value,
  sub,
  tone = "primary",
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "primary" | "accent" | "success" | "warning" | "danger" | "neutral";
  className?: string;
}) {
  const tones = {
    primary: "text-primary",
    accent: "text-secondary",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
    neutral: "text-ink",
  };
  return (
    <div className={cn("card px-4 py-3.5", className)}>
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">{label}</p>
      <p className={cn("mt-1 text-xl font-semibold tabular-nums", tones[tone])}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-ink-muted">{sub}</p> : null}
    </div>
  );
}
