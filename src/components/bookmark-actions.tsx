"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { Trash2 } from "lucide-react";

export function BookmarkActions({ questionId }: { questionId: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  async function remove() {
    setBusy(true);
    try {
      await fetch(`/api/bookmarks?questionId=${questionId}`, { method: "DELETE" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="ghost" size="sm" onClick={remove} loading={busy}>
      <Trash2 className="h-3.5 w-3.5" aria-hidden />
      Remove
    </Button>
  );
}
