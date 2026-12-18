import { beforeEach, expect, test, vi } from "vitest";

const auth = {
  getSession: vi.fn(async () => ({ data: { session: { user: { email: "chefe@login.qualinutri.invalid" } } } })),
  signInWithPassword: vi.fn(async (): Promise<{ error: unknown }> => ({ error: null })),
  signOut: vi.fn(async () => undefined),
};
const invoke = vi.fn(async (): Promise<{ error: unknown }> => ({ error: null }));
vi.mock("../../src/lib/supabase", () => ({ supabase: { auth, functions: { invoke } } }));

// O serviço de verdade, sem o gêmeo da demonstração.
const load = async () => (await vi.importActual<typeof import("../../src/services/passwordService")>("../../src/services/passwordService?real"));

beforeEach(() => { vi.clearAllMocks(); });

test("depois de trocar a senha, entra de novo com ela", async () => {
  await (await load()).changeInitialPassword("senha-nova");
  expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "chefe@login.qualinutri.invalid", password: "senha-nova" });
  expect(auth.signOut).not.toHaveBeenCalled();
});

test("se não conseguir entrar de novo, volta ao login", async () => {
  auth.signInWithPassword.mockResolvedValueOnce({ error: { code: "x" } });
  await (await load()).changeInitialPassword("senha-nova");
  expect(auth.signOut).toHaveBeenCalled();
});

test("troca recusada não mexe na sessão", async () => {
  invoke.mockResolvedValueOnce({ error: { status: 400 } });
  await expect((await load()).changeInitialPassword("senha-nova")).rejects.toThrow("Não foi possível alterar a senha.");
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
});
