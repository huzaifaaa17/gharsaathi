import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccountSchema, groupFilesByBucket } from "./schemas";

vi.mock("server-only", () => ({}));

class RedirectError extends Error {
  constructor(public path: string) {
    super(`redirect ${path}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new RedirectError(path);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const rpc = vi.fn();
const remove = vi.fn();
const from = vi.fn(() => ({ remove }));
const signOut = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, storage: { from }, auth: { signOut } }) }));

const requireUser = vi.fn(async () => ({ id: "u1", email: "a@b.co", displayName: "A", roles: ["customer"] }));
vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));

const { deleteAccountAction } = await import("./actions");

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectError) return e.path;
    throw e;
  }
  throw new Error("expected a redirect");
}

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: [], error: null });
  remove.mockReset().mockResolvedValue({ data: [], error: null });
  from.mockClear();
  signOut.mockReset().mockResolvedValue({ error: null });
  requireUser.mockClear();
});

describe("deleteAccountSchema", () => {
  it("accepts only DELETE in capitals (spaces around are ignored)", () => {
    expect(deleteAccountSchema.safeParse({ confirm: "DELETE" }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ confirm: "  DELETE " }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ confirm: "delete" }).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ confirm: "" }).success).toBe(false);
  });
});

describe("groupFilesByBucket", () => {
  it("groups paths per bucket and skips empty rows", () => {
    const groups = groupFilesByBucket([
      { bucket_id: "avatars", path: "u1/me.jpg" },
      { bucket_id: "identity-documents", path: "u1/f.jpg" },
      { bucket_id: "identity-documents", path: "u1/b.jpg" },
      { bucket_id: "", path: "x" },
    ]);
    expect(Object.fromEntries(groups)).toEqual({ avatars: ["u1/me.jpg"], "identity-documents": ["u1/f.jpg", "u1/b.jpg"] });
  });
});

describe("deleteAccountAction", () => {
  it("refuses without the typed confirmation and never calls the database", async () => {
    const result = await deleteAccountAction({ confirm: "yes" });
    expect(result.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("shows the database's reason when unfinished work blocks deletion", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "55000", message: "Close your open job posts first." } });
    expect(await deleteAccountAction({ confirm: "DELETE" })).toEqual({ ok: false, error: "Close your open job posts first." });
    expect(signOut).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes, removes the user's files per bucket, signs out and redirects", async () => {
    rpc.mockResolvedValueOnce({
      data: [
        { bucket_id: "avatars", path: "u1/me.jpg" },
        { bucket_id: "identity-documents", path: "u1/f.jpg" },
        { bucket_id: "identity-documents", path: "u1/b.jpg" },
      ],
      error: null,
    });
    expect(await redirectOf(deleteAccountAction({ confirm: "DELETE" }))).toBe("/login?notice=account-deleted");
    expect(rpc).toHaveBeenCalledWith("delete_my_account", { p_confirm: "DELETE" });
    expect(from).toHaveBeenCalledWith("avatars");
    expect(from).toHaveBeenCalledWith("identity-documents");
    expect(remove).toHaveBeenCalledWith(["u1/f.jpg", "u1/b.jpg"]);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("still signs out when a file cannot be removed", async () => {
    rpc.mockResolvedValueOnce({ data: [{ bucket_id: "avatars", path: "u1/me.jpg" }], error: null });
    remove.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await redirectOf(deleteAccountAction({ confirm: "DELETE" }))).toBe("/login?notice=account-deleted");
    expect(signOut).toHaveBeenCalled();
    log.mockRestore();
  });

  it("requires a signed-in user", async () => {
    requireUser.mockImplementationOnce(async () => {
      throw new RedirectError("/login");
    });
    expect(await redirectOf(deleteAccountAction({ confirm: "DELETE" }))).toBe("/login");
    expect(rpc).not.toHaveBeenCalled();
  });
});
