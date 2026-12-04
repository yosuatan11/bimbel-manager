"use server";
import { requireUser, auth } from "./auth";
import { execute } from "./service";
import { BusinessError } from "@bimbel/domain";
import { Prisma } from "@bimbel/db";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
export type ActionState = { ok: boolean; message: string; link?: string };
export async function mutate(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const data: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    const values = form.getAll(key);
    data[key] = values.length > 1 ? values : values[0];
  }
  try {
    const result = await execute(actor, String(form.get("command")), data);
    revalidatePath("/", "layout");
    return { ok: true, ...result };
  } catch (error) {
    if (error instanceof BusinessError)
      return { ok: false, message: error.message };
    if (error instanceof z.ZodError)
      return {
        ok: false,
        message:
          "Periksa isian: " +
          error.issues
            .map((i) => i.path.join(".") + " — " + i.message)
            .join("; "),
      };
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      return {
        ok: false,
        message: "Data sudah ada atau telah diproses. Muat ulang halaman.",
      };
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    )
      return {
        ok: false,
        message: "Data sedang diperbarui pengguna lain. Silakan coba lagi.",
      };
    console.error("Mutation failed", {
      command: form.get("command"),
      type: error instanceof Error ? error.name : "unknown",
    });
    return {
      ok: false,
      message: "Perubahan belum tersimpan. Periksa koneksi lalu coba kembali.",
    };
  }
}
export async function logout() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
