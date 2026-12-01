"use client";

import { useUi } from "@/lib/experience-store";

/** Quiet loading note while the garden compiles; hidden once the scene is live. */
export function SceneStatus() {
  const status = useUi((s) => s.sceneStatus);
  const loading = status === "loading";
  return (
    <p
      role="status"
      className="flex items-center gap-2 transition-opacity duration-700"
      style={{ opacity: loading ? 1 : 0 }}
    >
      {loading ? (
        <>
          <span aria-hidden="true" className="relative block h-px w-8 overflow-hidden bg-petal/15">
            <span className="absolute inset-y-0 left-0 w-1/2 animate-[zen-load_1.6s_ease-in-out_infinite] bg-sakura" />
          </span>
          Growing the garden
        </>
      ) : null}
    </p>
  );
}
