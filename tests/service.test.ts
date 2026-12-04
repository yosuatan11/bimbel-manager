import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { db } from "../packages/db/src/index";
import { execute, type Actor } from "../apps/web/src/server/service";
import { randomUUID } from "node:crypto";
const suite = process.env.TEST_DATABASE_URL ? describe : describe.skip;
suite("Transactional bimbel workflows (dedicated test database)", () => {
  const prefix = "test-" + randomUUID();
  const owner: Actor = { id: prefix + "-owner", role: "OWNER" },
    teacher: Actor = { id: prefix + "-teacher", role: "TEACHER" },
    replacement: Actor = { id: prefix + "-replacement", role: "TEACHER" };
  const date = (d: Date) =>
    new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 16);
  let sequence = 0;
  const time = () => new Date(Date.now() - 86400000 * (30 + sequence++));
  beforeAll(async () => {
    await db.user.createMany({
      data: [
        { ...owner, name: "Test owner", email: owner.id + "@test.invalid" },
        {
          ...teacher,
          name: "Test teacher",
          email: teacher.id + "@test.invalid",
        },
        {
          ...replacement,
          name: "Replacement",
          email: replacement.id + "@test.invalid",
        },
      ],
    });
    await db.settings.upsert({
      where: { id: "main" },
      create: {
        id: "main",
        maxMakeups: 2,
        minNoticeHours: 3,
        linkDays: 7,
        durationMinutes: 60,
        makeupAbsencePolicy: "RESCHEDULE",
      },
      update: {
        maxMakeups: 2,
        minNoticeHours: 3,
        linkDays: 7,
        durationMinutes: 60,
        makeupAbsencePolicy: "RESCHEDULE",
      },
    });
  });
  afterAll(async () => {
    const students = await db.student.findMany({
      where: { name: { startsWith: prefix } },
      select: { id: true },
    });
    const studentIds = students.map((s) => s.id);
    const cycles = await db.cycle.findMany({
      where: { studentId: { in: studentIds } },
      select: { id: true },
    });
    const cycleIds = cycles.map((c) => c.id);
    const people = [owner.id, teacher.id, replacement.id];
    await db.fee.deleteMany({ where: { teacherId: { in: people } } });
    await db.payout.deleteMany({ where: { teacherId: { in: people } } });
    await db.report.deleteMany({
      where: { participation: { cycleId: { in: cycleIds } } },
    });
    await db.participation.deleteMany({ where: { cycleId: { in: cycleIds } } });
    await db.lesson.deleteMany({ where: { teacherId: { in: people } } });
    await db.makeup.deleteMany({
      where: { slot: { cycleId: { in: cycleIds } } },
    });
    await db.slot.deleteMany({ where: { cycleId: { in: cycleIds } } });
    await db.cycle.deleteMany({ where: { id: { in: cycleIds } } });
    await db.parentLink.deleteMany({
      where: { studentId: { in: studentIds } },
    });
    await db.student.deleteMany({ where: { id: { in: studentIds } } });
    await db.auditEvent.deleteMany({ where: { actorId: { in: people } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
    await db.$disconnect();
  });
  async function fixture(
    options: {
      max?: number;
      policy?: string;
      total?: number;
      percent?: number;
    } = {},
  ) {
    const student = await db.student.create({
      data: {
        name: prefix + "-" + randomUUID(),
        level: "SD",
        guardianName: "Wali",
        guardianPhone: "test",
      },
    });
    const total = options.total ?? 8;
    const cycle = await db.cycle.create({
      data: {
        studentId: student.id,
        name: "Test cycle",
        service: "GROUP",
        price: 800000,
        total,
        teacherPercent: options.percent ?? 30,
        maxMakeups: options.max ?? 2,
        minNoticeHours: 3,
        makeupAbsencePolicy: options.policy ?? "RESCHEDULE",
        startsAt: new Date("2020-01-01"),
        paidAt: new Date("2020-01-01"),
        slots: {
          create: Array.from({ length: total }, (_, i) => ({
            number: i + 1,
            feeAmount: 30000,
          })),
        },
      },
    });
    const startsAt = time();
    const lesson = await db.lesson.create({
      data: {
        title: "Test lesson",
        teacherId: teacher.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3600000),
        location: "Test",
        participants: { create: { cycleId: cycle.id } },
      },
      include: { participants: true },
    });
    return { student, cycle, lesson, p: lesson.participants[0] };
  }
  function attendance(
    f: Awaited<ReturnType<typeof fixture>>,
    status = "PRESENT",
    notice?: Date,
  ) {
    return {
      id: f.lesson.id,
      version: 0,
      ["attendance_" + f.p.id]: status,
      ["reason_" + f.p.id]: status === "ABSENT" ? "Izin" : "",
      ["notice_" + f.p.id]: notice ? date(notice) : "",
    };
  }
  async function eligibleAbsence(f: Awaited<ReturnType<typeof fixture>>) {
    await execute(
      teacher,
      "attendance",
      attendance(
        f,
        "ABSENT",
        new Date(f.lesson.startsAt.getTime() - 4 * 3600000),
      ),
    );
    return db.makeup.findFirstOrThrow({
      where: { slot: { cycleId: f.cycle.id } },
    });
  }
  it("consumes a regular slot and awards one fee on attendance", async () => {
    const f = await fixture();
    await execute(teacher, "attendance", attendance(f));
    expect(
      await db.slot.count({
        where: { cycleId: f.cycle.id, consumedAt: { not: null } },
      }),
    ).toBe(1);
    const fee = await db.fee.findUniqueOrThrow({
      where: { participationId: f.p.id },
    });
    expect(fee.amount).toBe(30000);
    expect(fee.teacherId).toBe(teacher.id);
  });
  it("creates makeup on eligible absence, never a fee", async () => {
    const f = await fixture();
    await eligibleAbsence(f);
    expect(await db.fee.count({ where: { participationId: f.p.id } })).toBe(0);
    expect(
      await db.slot.count({
        where: { cycleId: f.cycle.id, consumedAt: { not: null } },
      }),
    ).toBe(1);
  });
  it("forfeits an absent slot if quota is zero", async () => {
    const f = await fixture({ max: 0 });
    await execute(
      teacher,
      "attendance",
      attendance(
        f,
        "ABSENT",
        new Date(f.lesson.startsAt.getTime() - 4 * 3600000),
      ),
    );
    expect(
      await db.makeup.count({ where: { slot: { cycleId: f.cycle.id } } }),
    ).toBe(0);
    expect(await db.fee.count({ where: { participationId: f.p.id } })).toBe(0);
  });
  it("blocks duplicate finalization even when submitted concurrently", async () => {
    const f = await fixture();
    const results = await Promise.allSettled([
      execute(teacher, "attendance", attendance(f)),
      execute(teacher, "attendance", attendance(f)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.fee.count({ where: { participationId: f.p.id } })).toBe(1);
    expect(
      await db.slot.count({
        where: { cycleId: f.cycle.id, consumedAt: { not: null } },
      }),
    ).toBe(1);
  });
  it("awards replacement teacher only, without consuming another slot", async () => {
    const f = await fixture();
    const makeup = await eligibleAbsence(f);
    const startsAt = new Date(f.lesson.endsAt.getTime() + 3600000);
    await execute(owner, "makeup-schedule", {
      makeupId: makeup.id,
      teacherId: replacement.id,
      startsAt: date(startsAt),
      duration: 60,
      location: "Test",
    });
    const p = await db.participation.findFirstOrThrow({
      where: { makeupId: makeup.id },
      include: { lesson: true },
    });
    await execute(replacement, "attendance", {
      id: p.lessonId,
      version: 0,
      ["attendance_" + p.id]: "PRESENT",
    });
    const fee = await db.fee.findUniqueOrThrow({
      where: { slotId: makeup.slotId },
    });
    expect(fee.teacherId).toBe(replacement.id);
    expect(fee.amount).toBe(30000);
    expect(
      await db.slot.count({
        where: { cycleId: f.cycle.id, consumedAt: { not: null } },
      }),
    ).toBe(1);
    expect(
      (await db.makeup.findUniqueOrThrow({ where: { id: makeup.id } })).status,
    ).toBe("COMPLETED");
  });
  it("rejects a second active replacement booking", async () => {
    const f = await fixture();
    const makeup = await eligibleAbsence(f);
    const args = {
      makeupId: makeup.id,
      teacherId: replacement.id,
      startsAt: date(new Date(f.lesson.endsAt.getTime() + 3600000)),
      duration: 60,
      location: "Test",
    };
    await execute(owner, "makeup-schedule", args);
    await expect(
      execute(owner, "makeup-schedule", { ...args, startsAt: date(time()) }),
    ).rejects.toThrow("sudah dijadwalkan");
  });
  for (const policy of ["RESCHEDULE", "FORFEIT"])
    it(`applies replacement absence policy ${policy} without fee`, async () => {
      const f = await fixture({ policy });
      const makeup = await eligibleAbsence(f);
      await execute(owner, "makeup-schedule", {
        makeupId: makeup.id,
        teacherId: replacement.id,
        startsAt: date(new Date(f.lesson.endsAt.getTime() + 3600000)),
        duration: 60,
        location: "Test",
      });
      const p = await db.participation.findFirstOrThrow({
        where: { makeupId: makeup.id },
      });
      await execute(replacement, "attendance", {
        id: p.lessonId,
        version: 0,
        ["attendance_" + p.id]: "ABSENT",
        ["reason_" + p.id]: "Izin",
      });
      expect(
        (await db.makeup.findUniqueOrThrow({ where: { id: makeup.id } }))
          .status,
      ).toBe(policy === "FORFEIT" ? "FORFEITED" : "OPEN");
      expect(await db.fee.count({ where: { slotId: makeup.slotId } })).toBe(0);
    });
  it("rejects teacher access to another teacher's lesson and owner commands", async () => {
    const f = await fixture();
    await expect(
      execute(replacement, "attendance", attendance(f)),
    ).rejects.toThrow("akun ini");
    await expect(execute(teacher, "settings", {})).rejects.toThrow(
      "Hanya pemilik",
    );
  });
  it("rolls back every child's attendance if any child is invalid", async () => {
    const f = await fixture();
    const extra = await fixture();
    await db.participation.update({
      where: { id: extra.p.id },
      data: { lessonId: f.lesson.id },
    });
    await expect(
      execute(teacher, "attendance", attendance(f)),
    ).rejects.toThrow();
    expect(await db.fee.count({ where: { participationId: f.p.id } })).toBe(0);
    expect(
      await db.slot.count({
        where: { cycleId: f.cycle.id, consumedAt: { not: null } },
      }),
    ).toBe(0);
  });
  it("pays only present children in a group", async () => {
    const f = await fixture();
    const extra = await fixture();
    await db.participation.update({
      where: { id: extra.p.id },
      data: { lessonId: f.lesson.id },
    });
    await execute(teacher, "attendance", {
      ...attendance(f),
      ["attendance_" + extra.p.id]: "ABSENT",
      ["reason_" + extra.p.id]: "Tanpa kabar",
    });
    expect(
      await db.fee.count({
        where: { participation: { lessonId: f.lesson.id } },
      }),
    ).toBe(1);
  });
  it("prevents early finalization", async () => {
    const f = await fixture();
    await db.lesson.update({
      where: { id: f.lesson.id },
      data: {
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 90000000),
      },
    });
    await expect(execute(teacher, "attendance", attendance(f))).rejects.toThrow(
      "belum dimulai",
    );
  });
  it("cancels without consuming a slot", async () => {
    const f = await fixture();
    await execute(owner, "cancel", {
      id: f.lesson.id,
      reason: "Guru berhalangan",
    });
    expect(
      await db.slot.count({
        where: { cycleId: f.cycle.id, consumedAt: { not: null } },
      }),
    ).toBe(0);
    await expect(
      execute(teacher, "attendance", attendance(f)),
    ).rejects.toThrow();
  });
  it("reopens unreported, unpaid attendance with audit history", async () => {
    const f = await fixture();
    await execute(teacher, "attendance", attendance(f));
    await execute(owner, "reopen", {
      id: f.lesson.id,
      reason: "Salah pilih status",
    });
    expect(await db.fee.count({ where: { participationId: f.p.id } })).toBe(0);
    expect(
      (await db.participation.findUniqueOrThrow({ where: { id: f.p.id } }))
        .attendance,
    ).toBeNull();
    expect(
      await db.auditEvent.count({
        where: { entityId: f.lesson.id, action: "reopen" },
      }),
    ).toBe(1);
  });
  it("requires owner approval and preserves published version while revision is pending", async () => {
    const f = await fixture();
    await execute(teacher, "attendance", attendance(f));
    const values = {
      participationId: f.p.id,
      topic: "Membaca",
      understanding: "GROWING",
      progress: "Meningkat",
      difficulty: "",
      nextSteps: "Latihan",
      intent: "SUBMITTED",
      expectedVersion: 0,
    };
    await execute(teacher, "report", values);
    const report = await db.report.findFirstOrThrow({
      where: { participationId: f.p.id },
    });
    expect(report.status).toBe("SUBMITTED");
    await expect(
      execute(teacher, "review", { id: report.id, decision: "APPROVED" }),
    ).rejects.toThrow();
    await execute(owner, "review", { id: report.id, decision: "APPROVED" });
    await execute(teacher, "report", {
      ...values,
      topic: "Membaca diperbarui",
      expectedVersion: report.version,
    });
    const rows = await db.report.findMany({
      where: { participationId: f.p.id },
      orderBy: { version: "asc" },
    });
    expect(rows.map((r) => r.status)).toEqual(["APPROVED", "SUBMITTED"]);
  });
  it("rejects reports for absent students", async () => {
    const f = await fixture();
    await eligibleAbsence(f);
    await expect(
      execute(teacher, "report", {
        participationId: f.p.id,
        topic: "Test",
        understanding: "GUIDED",
        intent: "DRAFT",
        expectedVersion: 0,
      }),
    ).rejects.toThrow("hadir");
  });
  it("pays a fee only once and prevents reopening settled records", async () => {
    const f = await fixture();
    await execute(teacher, "attendance", attendance(f));
    const fee = await db.fee.findUniqueOrThrow({
      where: { participationId: f.p.id },
    });
    const args = {
      teacherId: teacher.id,
      feeIds: [fee.id],
      paidAt: date(new Date()),
      reference: "TEST",
    };
    await execute(owner, "payout", args);
    await expect(execute(owner, "payout", args)).rejects.toThrow(
      "sudah dibayar",
    );
    await expect(
      execute(owner, "reopen", { id: f.lesson.id, reason: "Test" }),
    ).rejects.toThrow("sudah dibayar");
  });
  it("stores only hashed parent tokens and supports revocation", async () => {
    const f = await fixture();
    const result = await execute(owner, "parent-link", {
      studentId: f.student.id,
      days: 7,
    });
    expect(result.link).toMatch(/^\/p\/[A-Za-z0-9_-]{43}$/);
    const link = await db.parentLink.findFirstOrThrow({
      where: { studentId: f.student.id },
    });
    expect(link.tokenHash).not.toContain(result.link!.slice(3));
    await execute(owner, "revoke-link", { id: link.id });
    expect(
      (await db.parentLink.findUniqueOrThrow({ where: { id: link.id } }))
        .revokedAt,
    ).not.toBeNull();
  });
  it("rejects overlapping teacher schedules and overbooking a cycle", async () => {
    const f = await fixture({ total: 1 });
    const args = {
      title: "Collision",
      teacherId: teacher.id,
      location: "Test",
      startsAt: date(f.lesson.startsAt),
      duration: 60,
      repeat: 1,
      cycleIds: [f.cycle.id],
    };
    await expect(execute(owner, "schedule", args)).rejects.toThrow("jatah");
    const other = await fixture();
    await expect(
      execute(owner, "schedule", { ...args, cycleIds: [other.cycle.id] }),
    ).rejects.toThrow("bentrok");
  });
});
