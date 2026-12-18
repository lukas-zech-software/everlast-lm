import type { ReactNode } from "react";
import { AppGate } from "../components/app-gate.tsx";
import { HomePage } from "../features/home/home-page.tsx";

/** `/` — the notebook home (FR-041, FR-018). */
export default function Page(): ReactNode {
  return (
    <AppGate>
      <HomePage />
    </AppGate>
  );
}
