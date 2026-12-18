import { lazy, Suspense } from "react";
import { CommercialDataProvider } from "./CommercialDataProvider";
import { App } from "./App";
import { cloudWorkspaceEnabled } from "../demo/store/mode";

// Só o modo nuvem baixa as telas de entrada.
const CloudGate = cloudWorkspaceEnabled ? lazy(() => import("./CloudGate")) : null;

export function AuthGate() {
  const app = <CommercialDataProvider><App /></CommercialDataProvider>;
  return CloudGate ? <Suspense fallback={null}><CloudGate>{app}</CloudGate></Suspense> : app;
}
