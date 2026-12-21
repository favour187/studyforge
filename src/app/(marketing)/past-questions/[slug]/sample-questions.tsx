import type { PublicQuestion } from "@/lib/public-bank";

/** Server-rendered sample questions with tap-to-reveal answers. */
export function SampleQuestions({ questions }: { questions: PublicQuestion[] }) {
  return (
    <ol className="mt-5 space-y-6">
      {questions.map((q, i) => {
        const correct = q.options.find((o) => o.is_correct);
        return (
          <li key={q.id} className="rounded-card border border-line bg-surface p-5">
            <p className="text-sm font-medium leading-relaxed">
              {i + 1}. {q.stem}
              {q.year ? <span className="ml-2 text-ink-faint">({q.year})</span> : null}
            </p>
            <ul className="mt-3 space-y-1.5">
              {q.options.map((o) => (
                <li key={o.label} className="text-sm text-ink">
                  <span className="font-medium">{o.label}.</span> {o.text}
                </li>
              ))}
            </ul>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-primary">
                Show answer &amp; explanation
              </summary>
              <p className="mt-2 text-sm text-ink">
                <strong>
                  {correct ? `${correct.label}. ${correct.text}` : "See explanation"}
                </strong>
              </p>
              {q.explanation ? (
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  {q.explanation.slice(0, 600)}
                </p>
              ) : null}
            </details>
          </li>
        );
      })}
    </ol>
  );
}
