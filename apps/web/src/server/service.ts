import { randomBytes, createHash, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { db, Prisma } from "@bimbel/db";
import {
  allocateFee,
  BusinessError,
  jakartaDate,
  qualifiesForMakeup,
} from "@bimbel/domain";
import { z } from "zod";

export type Actor = { id: string; role: "OWNER" | "TEACHER" };
type Tx = Prisma.TransactionClient;
const text = z.string().trim().min(1).max(200);
const note = z.string().trim().max(4000).default("");
const integer = (min: number, max: number) =>
  z.coerce.number().int().min(min).max(max);
const id = z.string().min(1).max(100);
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const service = z.enum(["GROUP", "PRIVATE"]);
const date = z.string().transform(jakartaDate);
const strList = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : [v]));
const rules = z.object({
  name: text,
  groupPercent: integer(0, 100),
  privatePercent: integer(0, 100),
  maxMakeups: integer(0, 100),
  minNoticeHours: integer(0, 168),
  linkDays: integer(1, 90),
  durationMinutes: integer(15, 480),
  makeupAbsencePolicy: z.enum(["RESCHEDULE", "FORFEIT"]),
});

export function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
function owner(actor: Actor) {
  if (actor.role !== "OWNER")
    throw new BusinessError("Hanya pemilik yang dapat melakukan tindakan ini.");
}
async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  entityId: string,
  detail = "",
) {
  await tx.auditEvent.create({
    data: { actorId: actor.id, action, entityId, detail },
  });
}
export async function transaction<T>(fn: (tx: Tx) => Promise<T>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15000,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034" &&
        attempt < 2
      )
        continue;
      throw error;
    }
  }
  throw new BusinessError("Data sedang berubah. Silakan coba lagi.");
}
async function getLesson(tx: Tx, actor: Actor, lessonId: string) {
  const lesson = await tx.lesson.findUnique({
    where: { id: lessonId },
    include: {
      participants: {
        include: {
          cycle: { include: { slots: { include: { makeup: true } } } },
          makeup: { include: { slot: true } },
        },
      },
    },
  });
  if (!lesson || (actor.role !== "OWNER" && actor.id !== lesson.teacherId))
    throw new BusinessError("Pertemuan tidak tersedia untuk akun ini.");
  return lesson;
}
async function checkConflict(
  tx: Tx,
  teacherId: string,
  studentIds: string[],
  startsAt: Date,
  endsAt: Date,
  excludeIds: string[] = [],
) {
  const collision = await tx.lesson.findFirst({
    where: {
      id: { notIn: excludeIds },
      status: { not: "CANCELLED" },
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
      OR: [
        { teacherId },
        {
          participants: { some: { cycle: { studentId: { in: studentIds } } } },
        },
      ],
    },
  });
  if (collision)
    throw new BusinessError(
      "Jadwal bentrok dengan " +
        collision.title +
        ". Pilih waktu atau guru lain.",
    );
}

export async function execute(
  actor: Actor,
  command: string,
  data: Record<string, unknown>,
): Promise<{ message: string; link?: string }> {
  // Actor is obtained from the authenticated server session, never from form input.
  const validActor = await db.user.findFirst({
    where: { id: actor.id, active: true, role: actor.role },
  });
  if (!validActor) throw new BusinessError("Akun tidak aktif.");
  if (!["attendance", "report", "password"].includes(command)) owner(actor);

  if (command === "settings") {
    const values = rules.parse(data);
    await transaction(async (tx) => {
      await tx.settings.upsert({
        where: { id: "main" },
        create: { id: "main", ...values },
        update: values,
      });
      await audit(
        tx,
        actor,
        command,
        "main",
        "Aturan diperbarui; siklus lama tidak berubah.",
      );
    });
  } else if (command === "student") {
    const values = z
      .object({
        name: text,
        level: text,
        school: note,
        guardianName: text,
        guardianPhone: text,
        address: note,
        notes: note,
      })
      .parse(data);
    await transaction(async (tx) => {
      const result = data.id
        ? await tx.student.update({
            where: { id: id.parse(data.id) },
            data: values,
          })
        : await tx.student.create({ data: values });
      await audit(tx, actor, command, result.id);
    });
  } else if (command === "student-active") {
    const values = z.object({ id, active: bool }).parse(data);
    await transaction(async (tx) => {
      await tx.student.update({
        where: { id: values.id },
        data: { active: values.active },
      });
      await audit(tx, actor, command, values.id, String(values.active));
    });
  } else if (command === "teacher") {
    const values = z
      .object({
        name: text,
        email: z.email(),
        phone: note,
        subjects: note,
        password: z.string().min(12).max(128),
      })
      .parse(data);
    const password = await hashPassword(values.password);
    await transaction(async (tx) => {
      const teacherId = randomUUID();
      await tx.user.create({
        data: {
          id: teacherId,
          name: values.name,
          email: values.email.toLowerCase(),
          phone: values.phone,
          subjects: values.subjects,
          role: "TEACHER",
          accounts: {
            create: {
              id: randomUUID(),
              accountId: teacherId,
              providerId: "credential",
              password,
            },
          },
        },
      });
      await audit(tx, actor, command, teacherId);
    });
  } else if (command === "teacher-active") {
    const values = z.object({ id, active: bool }).parse(data);
    await transaction(async (tx) => {
      const teacher = await tx.user.findFirst({
        where: { id: values.id, role: "TEACHER" },
      });
      if (!teacher) throw new BusinessError("Guru tidak ditemukan.");
      await tx.user.update({
        where: { id: teacher.id },
        data: { active: values.active },
      });
      if (!values.active)
        await tx.authSession.deleteMany({ where: { userId: teacher.id } });
      await audit(tx, actor, command, teacher.id, String(values.active));
    });
  } else if (command === "password") {
    const values = z
      .object({ password: z.string().min(12).max(128) })
      .parse(data);
    // Password changes are handled by Better Auth with current-password verification.
    void values;
    throw new BusinessError("Gunakan formulir ubah kata sandi akun.");
  } else if (command === "class") {
    const values = z
      .object({
        name: text,
        subject: text,
        service,
        location: text,
        studentIds: strList.default([]),
      })
      .parse(data);
    if (values.service === "PRIVATE" && values.studentIds.length !== 1)
      throw new BusinessError("Kelas privat harus memiliki satu siswa.");
    await transaction(async (tx) => {
      const { studentIds, ...fields } = values;
      const group = data.id
        ? await tx.classGroup.update({
            where: { id: id.parse(data.id) },
            data: fields,
          })
        : await tx.classGroup.create({ data: fields });
      await tx.membership.updateMany({
        where: { classId: group.id },
        data: { active: false },
      });
      for (const studentId of new Set(studentIds))
        await tx.membership.upsert({
          where: { classId_studentId: { classId: group.id, studentId } },
          create: { classId: group.id, studentId },
          update: { active: true },
        });
      await audit(tx, actor, command, group.id);
    });
  } else if (command === "package-template") {
    const values = z
      .object({
        name: text,
        service,
        price: integer(1, 1_000_000_000),
        total: integer(1, 100),
      })
      .parse(data);
    await transaction(async (tx) => {
      const item = data.id
        ? await tx.packageTemplate.update({
            where: { id: id.parse(data.id) },
            data: values,
          })
        : await tx.packageTemplate.create({ data: values });
      await audit(tx, actor, command, item.id);
    });
  } else if (command === "package-template-active") {
    const values = z.object({ id, active: bool }).parse(data);
    await transaction(async (tx) => {
      await tx.packageTemplate.update({
        where: { id: values.id },
        data: { active: values.active },
      });
      await audit(tx, actor, command, values.id, String(values.active));
    });
  } else if (command === "cycle") {
    const values = z
      .object({
        studentId: id,
        name: text,
        service,
        price: integer(1, 1_000_000_000),
        total: integer(1, 100),
        teacherPercent: integer(0, 100),
        startsAt: date,
      })
      .parse(data);
    await transaction(async (tx) => {
      const settings = await tx.settings.findUnique({ where: { id: "main" } });
      if (
        settings?.maxMakeups == null ||
        settings.minNoticeHours == null ||
        !settings.makeupAbsencePolicy
      )
        throw new BusinessError(
          "Lengkapi aturan penggantian di Pengaturan terlebih dahulu.",
        );
      const student = await tx.student.findFirst({
        where: { id: values.studentId, active: true },
      });
      if (!student) throw new BusinessError("Siswa tidak aktif.");
      const cycle = await tx.cycle.create({
        data: {
          ...values,
          maxMakeups: settings.maxMakeups,
          minNoticeHours: settings.minNoticeHours,
          makeupAbsencePolicy: settings.makeupAbsencePolicy,
          slots: {
            create: Array.from({ length: values.total }, (_, i) => ({
              number: i + 1,
              feeAmount: allocateFee(
                values.price,
                values.total,
                values.teacherPercent,
                i,
              ),
            })),
          },
        },
      });
      await audit(
        tx,
        actor,
        command,
        cycle.id,
        "Siklus dibuat dengan snapshot aturan.",
      );
    });
  } else if (command === "payment") {
    const values = z
      .object({ id, paidAt: date, paymentMethod: text, paymentReference: note })
      .parse(data);
    if (values.paidAt > new Date())
      throw new BusinessError("Tanggal pembayaran tidak boleh di masa depan.");
    await transaction(async (tx) => {
      const result = await tx.cycle.updateMany({
        where: { id: values.id, paidAt: null },
        data: {
          paidAt: values.paidAt,
          paymentMethod: values.paymentMethod,
          paymentReference: values.paymentReference,
        },
      });
      if (!result.count)
        throw new BusinessError(
          "Pembayaran sudah tercatat atau siklus tidak ditemukan.",
        );
      await audit(tx, actor, command, values.id, "Lunas sesuai harga paket.");
    });
  } else if (command === "schedule") {
    const values = z
      .object({
        title: text,
        teacherId: id,
        classId: z.string().optional(),
        location: text,
        startsAt: date,
        duration: integer(15, 480),
        repeat: integer(1, 24),
        cycleIds: strList.pipe(z.array(id).min(1)),
      })
      .parse(data);
    await transaction(async (tx) => {
      if (
        !(await tx.user.findFirst({
          where: { id: values.teacherId, role: "TEACHER", active: true },
        }))
      )
        throw new BusinessError("Pilih guru aktif.");
      const cycles = await tx.cycle.findMany({
        where: {
          id: { in: [...new Set(values.cycleIds)] },
          paidAt: { not: null },
          student: { active: true },
        },
        include: {
          slots: true,
          participants: {
            where: { makeupId: null, lesson: { status: "SCHEDULED" } },
          },
        },
      });
      if (
        cycles.length !== values.cycleIds.length ||
        new Set(cycles.map((c) => c.studentId)).size !== cycles.length
      )
        throw new BusinessError("Pilih satu siklus lunas per anak.");
      if (cycles.some((c) => c.service === "PRIVATE") && cycles.length > 1)
        throw new BusinessError("Pertemuan privat hanya untuk satu anak.");
      if (values.classId) {
        const group = await tx.classGroup.findUnique({
          where: { id: values.classId },
          include: { memberships: { where: { active: true } } },
        });
        if (
          !group ||
          cycles.some(
            (c) =>
              c.service !== group.service ||
              !group.memberships.some((m) => m.studentId === c.studentId),
          )
        )
          throw new BusinessError("Peserta atau layanan tidak sesuai kelas.");
      }
      const seriesId = values.repeat > 1 ? randomUUID() : null;
      for (const cycle of cycles)
        if (
          cycle.slots.filter((s) => !s.consumedAt).length -
            cycle.participants.length <
          values.repeat
        )
          throw new BusinessError(
            "Sisa jatah setelah jadwal terpesan tidak cukup untuk " +
              cycle.name +
              ".",
          );
      for (let i = 0; i < values.repeat; i++) {
        const startsAt = new Date(values.startsAt.getTime() + i * 7 * 86400000);
        const endsAt = new Date(startsAt.getTime() + values.duration * 60000);
        if (cycles.some((c) => startsAt < c.startsAt))
          throw new BusinessError("Jadwal mendahului tanggal mulai siklus.");
        await checkConflict(
          tx,
          values.teacherId,
          cycles.map((c) => c.studentId),
          startsAt,
          endsAt,
        );
        const lesson = await tx.lesson.create({
          data: {
            title: values.title,
            teacherId: values.teacherId,
            classId: values.classId || null,
            location: values.location,
            startsAt,
            endsAt,
            seriesId,
            participants: { create: cycles.map((c) => ({ cycleId: c.id })) },
          },
        });
        await audit(tx, actor, command, lesson.id);
      }
    });
  } else if (command === "makeup-schedule") {
    const values = z
      .object({
        makeupId: id,
        teacherId: id,
        startsAt: date,
        duration: integer(15, 480),
        location: text,
      })
      .parse(data);
    await transaction(async (tx) => {
      const makeup = await tx.makeup.findUnique({
        where: { id: values.makeupId },
        include: {
          slot: { include: { cycle: { include: { student: true } } } },
          attempts: { include: { lesson: true } },
        },
      });
      if (
        !makeup ||
        makeup.status !== "OPEN" ||
        makeup.attempts.some((a) => a.lesson.status === "SCHEDULED")
      )
        throw new BusinessError(
          "Hak pengganti tidak tersedia atau sudah dijadwalkan.",
        );
      if (makeup.slot.consumedAt && values.startsAt <= makeup.slot.consumedAt)
        throw new BusinessError(
          "Jadwal pengganti harus setelah pertemuan asal.",
        );
      if (
        !(await tx.user.findFirst({
          where: { id: values.teacherId, role: "TEACHER", active: true },
        }))
      )
        throw new BusinessError("Pilih guru aktif.");
      const endsAt = new Date(
        values.startsAt.getTime() + values.duration * 60000,
      );
      await checkConflict(
        tx,
        values.teacherId,
        [makeup.slot.cycle.studentId],
        values.startsAt,
        endsAt,
      );
      const lesson = await tx.lesson.create({
        data: {
          title: "Pengganti · " + makeup.slot.cycle.student.name,
          teacherId: values.teacherId,
          startsAt: values.startsAt,
          endsAt,
          location: values.location,
          participants: {
            create: { cycleId: makeup.slot.cycleId, makeupId: makeup.id },
          },
        },
      });
      await audit(tx, actor, command, lesson.id);
    });
  } else if (command === "reschedule") {
    const values = z
      .object({
        id,
        teacherId: id,
        startsAt: date,
        duration: integer(15, 480),
        scope: z.enum(["ONE", "FUTURE"]),
        reason: text,
      })
      .parse(data);
    await transaction(async (tx) => {
      const first = await getLesson(tx, actor, values.id);
      if (first.status !== "SCHEDULED")
        throw new BusinessError(
          "Hanya jadwal yang belum selesai dapat diubah.",
        );
      if (
        !(await tx.user.findFirst({
          where: { id: values.teacherId, role: "TEACHER", active: true },
        }))
      )
        throw new BusinessError("Guru tidak aktif.");
      const lessons = await tx.lesson.findMany({
        where:
          values.scope === "FUTURE" && first.seriesId
            ? {
                seriesId: first.seriesId,
                startsAt: { gte: first.startsAt },
                status: "SCHEDULED",
              }
            : { id: first.id },
        include: { participants: { include: { cycle: true } } },
        orderBy: { startsAt: "asc" },
      });
      const delta = values.startsAt.getTime() - first.startsAt.getTime();
      for (const lesson of lessons) {
        const startsAt = new Date(lesson.startsAt.getTime() + delta),
          endsAt = new Date(startsAt.getTime() + values.duration * 60000);
        if (lesson.participants.some((p) => startsAt < p.cycle.startsAt))
          throw new BusinessError("Jadwal mendahului siklus.");
        const originalSlots = await tx.makeup.findMany({
          where: {
            id: {
              in: lesson.participants.flatMap((p) =>
                p.makeupId ? [p.makeupId] : [],
              ),
            },
          },
          include: { slot: true },
        });
        if (
          originalSlots.some(
            (m) => m.slot.consumedAt && startsAt <= m.slot.consumedAt,
          )
        )
          throw new BusinessError(
            "Jadwal pengganti harus setelah pertemuan asal.",
          );
        await checkConflict(
          tx,
          values.teacherId,
          lesson.participants.map((p) => p.cycle.studentId),
          startsAt,
          endsAt,
          lessons.map((item) => item.id),
        );
        await tx.lesson.update({
          where: { id: lesson.id },
          data: {
            startsAt,
            endsAt,
            teacherId: values.teacherId,
            version: { increment: 1 },
          },
        });
        await audit(tx, actor, command, lesson.id, values.reason);
      }
    });
  } else if (command === "cancel") {
    const values = z.object({ id, reason: text }).parse(data);
    await transaction(async (tx) => {
      const lesson = await getLesson(tx, actor, values.id);
      if (lesson.status !== "SCHEDULED")
        throw new BusinessError("Pertemuan sudah diproses.");
      await tx.lesson.update({
        where: { id: lesson.id },
        data: {
          status: "CANCELLED",
          cancellationReason: values.reason,
          version: { increment: 1 },
        },
      });
      await audit(tx, actor, command, lesson.id, values.reason);
    });
  } else if (command === "attendance") {
    const values = z.object({ id, version: integer(0, 1_000_000) }).parse(data);
    await transaction(async (tx) => {
      const lesson = await getLesson(tx, actor, values.id);
      if (lesson.status === "COMPLETED")
        throw new BusinessError(
          "Kehadiran sudah difinalisasi; tidak ada potongan atau fee tambahan.",
        );
      if (lesson.status !== "SCHEDULED" || lesson.version !== values.version)
        throw new BusinessError("Jadwal sudah berubah. Muat ulang halaman.");
      if (lesson.startsAt > new Date())
        throw new BusinessError("Pertemuan belum dimulai.");
      for (const p of lesson.participants) {
        const attendance = z
          .enum(["PRESENT", "ABSENT"])
          .parse(data["attendance_" + p.id]);
        const raw = data["notice_" + p.id];
        const notifiedAt =
          typeof raw === "string" && raw ? jakartaDate(raw) : null;
        const absenceReason = note.parse(data["reason_" + p.id]);
        if (notifiedAt && notifiedAt > new Date())
          throw new BusinessError(
            "Waktu pemberitahuan tidak boleh di masa depan.",
          );
        if (attendance === "ABSENT" && !absenceReason)
          throw new BusinessError(
            "Isi alasan ketidakhadiran setiap anak yang absen.",
          );
        let slot;
        if (p.makeup) {
          if (p.makeup.status !== "OPEN")
            throw new BusinessError("Hak pengganti sudah digunakan.");
          slot = p.makeup.slot;
          if (attendance === "PRESENT")
            await tx.makeup.update({
              where: { id: p.makeup.id },
              data: { status: "COMPLETED" },
            });
          else if (p.cycle.makeupAbsencePolicy === "FORFEIT")
            await tx.makeup.update({
              where: { id: p.makeup.id },
              data: { status: "FORFEITED" },
            });
        } else {
          slot = p.cycle.slots
            .filter((s) => !s.consumedAt)
            .sort((a, b) => a.number - b.number)[0];
          if (!slot) throw new BusinessError("Jatah reguler sudah habis.");
          await tx.slot.update({
            where: { id: slot.id },
            data: { consumedAt: lesson.startsAt },
          });
          await tx.participation.update({
            where: { id: p.id },
            data: { originSlotId: slot.id },
          });
          if (
            attendance === "ABSENT" &&
            qualifiesForMakeup({
              startsAt: lesson.startsAt,
              notifiedAt,
              minNoticeHours: p.cycle.minNoticeHours,
              maxMakeups: p.cycle.maxMakeups,
              granted: p.cycle.slots.filter((s) => s.makeup).length,
            })
          )
            await tx.makeup.create({ data: { slotId: slot.id } });
        }
        await tx.participation.update({
          where: { id: p.id },
          data: {
            attendance,
            notifiedAt: attendance === "ABSENT" ? notifiedAt : null,
            absenceReason: attendance === "ABSENT" ? absenceReason : "",
          },
        });
        if (attendance === "PRESENT")
          await tx.fee.create({
            data: {
              slotId: slot.id,
              participationId: p.id,
              teacherId: lesson.teacherId,
              amount: slot.feeAmount,
              earnedAt: lesson.startsAt,
            },
          });
      }
      await tx.lesson.update({
        where: { id: lesson.id },
        data: { status: "COMPLETED", version: { increment: 1 } },
      });
      await audit(
        tx,
        actor,
        command,
        lesson.id,
        "Kehadiran, jatah, pengganti, dan fee diproses bersama.",
      );
    });
  } else if (command === "reopen") {
    const values = z.object({ id, reason: text }).parse(data);
    await transaction(async (tx) => {
      const lesson = await getLesson(tx, actor, values.id);
      if (lesson.status !== "COMPLETED")
        throw new BusinessError("Pertemuan belum selesai.");
      for (const p of lesson.participants) {
        if (await tx.report.count({ where: { participationId: p.id } }))
          throw new BusinessError(
            "Koreksi kehadiran setelah laporan dibuat memerlukan peninjauan manual; data tidak diubah.",
          );
        if (
          await tx.fee.count({
            where: { participationId: p.id, payoutId: { not: null } },
          })
        )
          throw new BusinessError(
            "Fee sudah dibayar. Koreksi memerlukan penyesuaian terpisah; data tidak diubah.",
          );
        if (p.originSlotId) {
          const makeup = await tx.makeup.findUnique({
            where: { slotId: p.originSlotId },
            include: { attempts: true },
          });
          if (makeup?.attempts.length)
            throw new BusinessError(
              "Sudah ada jadwal pengganti. Koreksi membutuhkan peninjauan manual.",
            );
          if (makeup) await tx.makeup.delete({ where: { id: makeup.id } });
          await tx.slot.update({
            where: { id: p.originSlotId },
            data: { consumedAt: null },
          });
        }
        if (p.makeupId) {
          const later = await tx.participation.count({
            where: {
              makeupId: p.makeupId,
              id: { not: p.id },
              lesson: {
                status: { not: "CANCELLED" },
                startsAt: { gt: lesson.startsAt },
              },
            },
          });
          if (later)
            throw new BusinessError(
              "Sudah ada percobaan pengganti berikutnya.",
            );
          await tx.makeup.update({
            where: { id: p.makeupId },
            data: { status: "OPEN" },
          });
        }
        await tx.fee.deleteMany({ where: { participationId: p.id } });
        await tx.participation.update({
          where: { id: p.id },
          data: {
            attendance: null,
            notifiedAt: null,
            absenceReason: "",
            originSlotId: null,
          },
        });
      }
      await tx.lesson.update({
        where: { id: lesson.id },
        data: { status: "SCHEDULED", version: { increment: 1 } },
      });
      await audit(tx, actor, command, lesson.id, values.reason);
    });
  } else if (command === "report") {
    const values = z
      .object({
        participationId: id,
        topic: text,
        understanding: z.enum(["GUIDED", "GROWING", "INDEPENDENT"]),
        progress: note,
        difficulty: note,
        nextSteps: note,
        intent: z.enum(["DRAFT", "SUBMITTED"]),
        expectedVersion: integer(0, 1_000_000),
      })
      .parse(data);
    await transaction(async (tx) => {
      const p = await tx.participation.findUnique({
        where: { id: values.participationId },
        include: {
          lesson: true,
          reports: { orderBy: { version: "desc" }, take: 1 },
        },
      });
      if (
        !p ||
        p.attendance !== "PRESENT" ||
        (actor.role !== "OWNER" && p.lesson.teacherId !== actor.id)
      )
        throw new BusinessError(
          "Laporan hanya untuk siswa yang hadir pada pertemuan Anda.",
        );
      const last = p.reports[0];
      if ((last?.version ?? 0) !== values.expectedVersion)
        throw new BusinessError("Laporan sudah berubah. Muat ulang.");
      if (last?.status === "SUBMITTED")
        throw new BusinessError("Laporan sedang diperiksa pemilik.");
      const fields = {
        topic: values.topic,
        understanding: values.understanding,
        progress: values.progress,
        difficulty: values.difficulty,
        nextSteps: values.nextSteps,
        status: values.intent,
        reviewNote: "",
      };
      let report;
      if (last && last.status !== "APPROVED")
        report = await tx.report.update({
          where: { id: last.id },
          data: { ...fields, version: last.version + 1 },
        });
      else
        report = await tx.report.create({
          data: {
            ...fields,
            participationId: p.id,
            authorId: actor.id,
            version: (last?.version ?? 0) + 1,
          },
        });
      await audit(tx, actor, command, report.id, values.intent);
    });
  } else if (command === "review") {
    const values = z
      .object({
        id,
        decision: z.enum(["APPROVED", "REVISION"]),
        reviewNote: note,
      })
      .parse(data);
    if (values.decision === "REVISION" && !values.reviewNote)
      throw new BusinessError("Isi catatan revisi.");
    await transaction(async (tx) => {
      const result = await tx.report.updateMany({
        where: { id: values.id, status: "SUBMITTED" },
        data: {
          status: values.decision,
          reviewNote: values.reviewNote,
          reviewedBy: actor.id,
          approvedAt: values.decision === "APPROVED" ? new Date() : null,
        },
      });
      if (!result.count)
        throw new BusinessError(
          "Laporan sudah diperiksa atau tidak ditemukan.",
        );
      await audit(tx, actor, command, values.id, values.decision);
    });
  } else if (command === "parent-link") {
    const values = z
      .object({ studentId: id, days: integer(1, 90) })
      .parse(data);
    const token = randomBytes(32).toString("base64url");
    await transaction(async (tx) => {
      const link = await tx.parentLink.create({
        data: {
          studentId: values.studentId,
          tokenHash: tokenHash(token),
          expiresAt: new Date(Date.now() + values.days * 86400000),
        },
      });
      await audit(tx, actor, command, link.id);
    });
    return {
      message: "Tautan dibuat. Salin sekarang; tautan lengkap tidak disimpan.",
      link: "/p/" + token,
    };
  } else if (command === "revoke-link") {
    const linkId = id.parse(data.id);
    await transaction(async (tx) => {
      await tx.parentLink.update({
        where: { id: linkId },
        data: { revokedAt: new Date() },
      });
      await audit(tx, actor, command, linkId);
    });
  } else if (command === "payout") {
    const values = z
      .object({
        teacherId: id,
        feeIds: strList.pipe(z.array(id).min(1)),
        paidAt: date,
        reference: text,
      })
      .parse(data);
    if (values.paidAt > new Date())
      throw new BusinessError("Tanggal pembayaran tidak boleh di masa depan.");
    await transaction(async (tx) => {
      const fees = await tx.fee.findMany({
        where: {
          id: { in: [...new Set(values.feeIds)] },
          teacherId: values.teacherId,
          payoutId: null,
        },
      });
      if (fees.length !== values.feeIds.length)
        throw new BusinessError(
          "Sebagian fee sudah dibayar atau tidak sesuai guru.",
        );
      if (fees.some((f) => f.earnedAt > values.paidAt))
        throw new BusinessError("Tanggal bayar mendahului pertemuan.");
      const payout = await tx.payout.create({
        data: {
          teacherId: values.teacherId,
          amount: fees.reduce((sum, f) => sum + f.amount, 0),
          paidAt: values.paidAt,
          reference: values.reference,
          fees: { connect: fees.map((f) => ({ id: f.id })) },
        },
      });
      await audit(tx, actor, command, payout.id);
    });
  } else throw new BusinessError("Tindakan tidak dikenal.");
  return { message: "Perubahan berhasil disimpan." };
}
