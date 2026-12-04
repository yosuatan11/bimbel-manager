import { test, expect, type Page } from "@playwright/test";
import { db } from "../../packages/db/src/index";
import {createHash} from "node:crypto";

async function resetDemoReview() {
  if (process.env.SEED_DEMO !== "true")
    throw new Error(
      "Browser tests require an isolated demonstration database with SEED_DEMO=true.",
    );
  await db.report.updateMany({
    where: {
      participation: { lessonId: "demo-past", cycleId: "demo-cycle-1" },
    },
    data: { status: "SUBMITTED", approvedAt: null, reviewedBy: null },
  });
  await db.parentLink.updateMany({
    where: { studentId: "demo-student-1", revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
test.beforeAll(resetDemoReview);
test.afterAll(async () => {
  await resetDemoReview();
  await db.$disconnect();
});
async function login(page: Page, teacher = false) {
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill(teacher ? "guru1@bimbel.test" : process.env.OWNER_EMAIL!);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill(
      teacher
        ? process.env.DEMO_TEACHER_PASSWORD!
        : process.env.OWNER_PASSWORD!,
    );
  await page.getByRole("button", { name: "Masuk ke ruang belajar" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: /Selamat datang/ }),
  ).toBeVisible();
}
test("owner can browse all operational screens on desktop and mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  await login(page);
  await page.screenshot({
    path: "test-results/dashboard-desktop.png",
    fullPage: true,
  });
  for (const [route, title] of [
    ["/siswa", "Siswa & perjalanan belajar"],
    ["/jadwal", "Jadwal belajar"],
    ["/laporan", "Laporan belajar"],
    ["/fee", "Fee mengajar"],
    ["/guru", "Guru & pendamping"],
    ["/kelas", "Kelas belajar"],
    ["/paket", "Katalog paket"],
    ["/pengaturan", "Pengaturan operasional"],
    ["/aktivitas", "Riwayat aktivitas"],
  ]) {
    await page.goto(route);
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of [
    "/",
    "/siswa",
    "/siswa/demo-student-1",
    "/jadwal",
    "/jadwal/demo-today-group",
    "/laporan",
    "/fee",
    "/pengaturan",
  ]) {
    await page.goto(route);
    await expect(
      page.getByRole("navigation", { name: "Navigasi mobile" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto("/");
  await page.screenshot({
    path: "test-results/dashboard-mobile.png",
    fullPage: true,
  });
  await page.goto("/siswa/demo-student-1");
  await page.getByText("+ Buat siklus baru",{exact:true}).click();
  await page.locator('form[data-command="cycle"] select[name="service"]').selectOption("PRIVATE");
  await expect(page.getByLabel("Persentase guru",{exact:false})).toHaveValue("70");
  await page.locator('form[data-command="cycle"] select[name="service"]').selectOption("GROUP");
  await expect(page.getByLabel("Persentase guru",{exact:false})).toHaveValue("30");
});
test("parent sees approved report only; revocation removes access", async ({
  page,
  browser,
}) => {
  await login(page);
  await page.goto("/siswa/demo-student-1");
  const access = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Akses orang tua", exact: true }),
  });
  await access.getByRole("button", { name: "Buat temporary link" }).click();
  await expect(access.getByLabel("Tautan orang tua")).toBeVisible();
  const url = await access.getByLabel("Tautan orang tua").inputValue();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const parent = await context.newPage();
  await parent.goto(url);
  await expect(
    parent.getByRole("heading", { name: "Langkah belajar Alya Putri" }),
  ).toBeVisible();
  await expect(parent.getByText("Catatan belajar segera hadir")).toBeVisible();
  await expect(parent.getByText("Ibu Maya")).toHaveCount(0);
  await expect(parent.getByText("Fee mengajar", { exact: true })).toHaveCount(
    0,
  );
  await page.goto("/laporan");
  const report = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Alya Putri", exact: true }),
  });
  await report.getByRole("button", { name: "Simpan pemeriksaan" }).click();
  await expect(
    page.getByText("Tidak ada laporan pada status ini"),
  ).toBeVisible();
  await parent.reload();
  await expect(parent.getByText("Membaca suku kata ba-bi-bu")).toBeVisible();
  expect(
    await parent.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await parent.screenshot({
    path: "test-results/parent-mobile.png",
    fullPage: true,
  });
  await parent.goto(url+"?studentId=demo-student-3");
  await expect(parent.getByRole("heading",{name:"Langkah belajar Alya Putri"})).toBeVisible();
  const tokenHash=createHash("sha256").update(new URL(url).pathname.split("/").pop()!).digest("hex");
  await db.parentLink.update({where:{tokenHash},data:{expiresAt:new Date(Date.now()-1000)}});
  await parent.reload();
  await expect(parent.getByRole("heading",{name:"Halaman tidak tersedia"})).toBeVisible();
  await db.parentLink.update({where:{tokenHash},data:{expiresAt:new Date(Date.now()+86400000)}});
  await page.goto("/siswa/demo-student-1");
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cabut akses" }).first().click();
  await expect(page.getByRole("button", { name: "Cabut akses" })).toHaveCount(0);
  await parent.reload();
  await expect(
    parent.getByRole("heading", { name: "Halaman tidak tersedia" }),
  ).toBeVisible();
  await context.close();
});
test("teacher cannot visit owner configuration or another teacher's session", async ({
  page,
}) => {
  await login(page, true);
  await page.goto("/pengaturan");
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/jadwal/demo-today-private");
  await expect(
    page.getByRole("heading", { name: "Halaman tidak tersedia" }),
  ).toBeVisible();
  await page.goto("/fee?teacher=demo-teacher-2");
  await expect(page.getByRole("heading", { name: "Fee saya" })).toBeVisible();
  await expect(page.getByText("Dimas Pratama", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
test("unauthenticated requests cannot access dashboards or register users", async ({
  request,
  page,
}) => {
  await page.goto("/siswa");
  await expect(page).toHaveURL(/\/login$/);
  const response = await request.post("/api/auth/sign-up/email", {
    headers: { origin: process.env.E2E_BASE_URL || "http://localhost:3000" },
    data: {
      name: "Uninvited",
      email: "uninvited@test.invalid",
      password: "Random-registration-123",
    },
  });
  expect(response.status()).toBeGreaterThanOrEqual(400);
});
