import { config } from "dotenv";
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
config({ path: "../../.env" });
const { db } = await import("./index");
async function main() {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase(),
    password = process.env.OWNER_PASSWORD;
  if (!email || !password || password.length < 12)
    throw new Error(
      "Set OWNER_EMAIL and OWNER_PASSWORD (minimum 12 characters) in .env.",
    );
  const existing = await db.user.findUnique({ where: { email } });
  if (existing && existing.role !== "OWNER")
    throw new Error(
      "OWNER_EMAIL belongs to a non-owner account; refusing to elevate it.",
    );
  if (!existing) {
    const id = randomUUID();
    await db.user.create({
      data: {
        id,
        email,
        name: process.env.OWNER_NAME || "Pemilik Bimbel",
        role: "OWNER",
        accounts: {
          create: {
            id: randomUUID(),
            accountId: id,
            providerId: "credential",
            password: await hashPassword(password),
          },
        },
      },
    });
  }
  await db.settings.upsert({
    where: { id: "main" },
    create: { id: "main", name: "Bimbel Agape" },
    update: { name: "Bimbel Agape" },
  });
  if (process.env.SEED_DEMO !== "true") return;
  const teacherPassword = process.env.DEMO_TEACHER_PASSWORD;
  if (!teacherPassword || teacherPassword.length < 12)
    throw new Error("Set DEMO_TEACHER_PASSWORD for demo data.");
  if (await db.student.count()) {
    console.log("Demo seed skipped: students already exist.");
    return;
  }
  const hash = await hashPassword(teacherPassword);
  for (const [index, name] of ["Rina Pramesti", "Dimas Pratama"].entries()) {
    const id = `demo-teacher-${index + 1}`;
    await db.user.upsert({
      where: { id },
      create: {
        id,
        name,
        email: `guru${index + 1}@bimbel.test`,
        role: "TEACHER",
        subjects: index ? "Matematika · SMP & SMA" : "Calistung · SD",
        accounts: {
          create: {
            id: randomUUID(),
            accountId: id,
            providerId: "credential",
            password: hash,
          },
        },
      },
      update: {},
    });
  }
  // Demonstration settings only. Real installations start with required policy fields empty.
  await db.settings.update({
    where: { id: "main" },
    data: {
      maxMakeups: 2,
      minNoticeHours: 3,
      linkDays: 7,
      durationMinutes: 60,
      makeupAbsencePolicy: "RESCHEDULE",
    },
  });
  const now = new Date();
  const localDay = new Date(now.getTime() + 7 * 3600000)
    .toISOString()
    .slice(0, 10);
  const start = new Date(now.getTime() - 30 * 86400000);
  const students = [
    { name: "Alya Putri", level: "Calistung", guardianName: "Ibu Maya" },
    { name: "Bima Aditya", level: "Kelas 2 SD", guardianName: "Ibu Ratna" },
    { name: "Nadia Zahra", level: "Kelas 8 SMP", guardianName: "Ibu Sari" },
    {
      name: "Raka Mahendra",
      level: "Kelas 11 SMA",
      guardianName: "Bapak Arif",
    },
  ];
  for (const [i, s] of students.entries()) {
    const studentId = `demo-student-${i + 1}`,
      cycleId = `demo-cycle-${i + 1}`,
      priv = i >= 2;
    await db.student.create({
      data: {
        id: studentId,
        ...s,
        guardianPhone: "Nomor contoh",
        address: priv ? "Alamat contoh — isi alamat operasional" : "",
        notes: "Data demonstrasi, bukan data siswa asli.",
      },
    });
    await db.cycle.create({
      data: {
        id: cycleId,
        studentId,
        name: priv ? "Matematika · 12 pertemuan" : "Calistung · 8 pertemuan",
        service: priv ? "PRIVATE" : "GROUP",
        price: priv ? 1200000 : 800000,
        total: priv ? 12 : 8,
        teacherPercent: priv ? 70 : 30,
        maxMakeups: 2,
        minNoticeHours: 3,
        makeupAbsencePolicy: "RESCHEDULE",
        startsAt: start,
        paidAt: start,
        paymentMethod: "Transfer (contoh)",
        slots: {
          create: Array.from({ length: priv ? 12 : 8 }, (_, n) => ({
            number: n + 1,
            feeAmount: priv ? 70000 : 30000,
          })),
        },
      },
    });
  }
  await db.classGroup.create({
    data: {
      id: "demo-class",
      name: "Calistung A",
      subject: "Membaca & berhitung",
      service: "GROUP",
      location: "Ruang belajar 1",
      memberships: {
        create: [
          { studentId: "demo-student-1" },
          { studentId: "demo-student-2" },
        ],
      },
    },
  });
  const today = new Date(localDay + "T15:00:00+07:00");
  await db.lesson.create({
    data: {
      id: "demo-today-group",
      title: "Calistung A",
      classId: "demo-class",
      teacherId: "demo-teacher-1",
      startsAt: today,
      endsAt: new Date(today.getTime() + 3600000),
      location: "Ruang belajar 1",
      participants: {
        create: [{ cycleId: "demo-cycle-1" }, { cycleId: "demo-cycle-2" }],
      },
    },
  });
  const privateTime = new Date(today.getTime() + 5400000);
  await db.lesson.create({
    data: {
      id: "demo-today-private",
      title: "Matematika · Nadia",
      teacherId: "demo-teacher-2",
      startsAt: privateTime,
      endsAt: new Date(privateTime.getTime() + 3600000),
      location: "Rumah Nadia (contoh)",
      participants: { create: { cycleId: "demo-cycle-3" } },
    },
  });
  const past = new Date(today.getTime() - 7 * 86400000);
  const lesson = await db.lesson.create({
    data: {
      id: "demo-past",
      title: "Calistung A",
      classId: "demo-class",
      teacherId: "demo-teacher-1",
      startsAt: past,
      endsAt: new Date(past.getTime() + 3600000),
      location: "Ruang belajar 1",
      status: "COMPLETED",
      version: 1,
      participants: {
        create: [
          { cycleId: "demo-cycle-1", attendance: "PRESENT" },
          {
            cycleId: "demo-cycle-2",
            attendance: "ABSENT",
            absenceReason: "Izin keluarga",
            notifiedAt: new Date(past.getTime() - 4 * 3600000),
          },
        ],
      },
    },
    include: { participants: true },
  });
  for (const p of lesson.participants) {
    const slot = await db.slot.findUniqueOrThrow({
      where: { cycleId_number: { cycleId: p.cycleId, number: 1 } },
    });
    await db.slot.update({
      where: { id: slot.id },
      data: { consumedAt: past },
    });
    await db.participation.update({
      where: { id: p.id },
      data: { originSlotId: slot.id },
    });
    if (p.attendance === "PRESENT") {
      await db.fee.create({
        data: {
          slotId: slot.id,
          participationId: p.id,
          teacherId: "demo-teacher-1",
          amount: slot.feeAmount,
          earnedAt: past,
        },
      });
      await db.report.create({
        data: {
          participationId: p.id,
          authorId: "demo-teacher-1",
          version: 1,
          status: "SUBMITTED",
          topic: "Membaca suku kata ba-bi-bu",
          understanding: "GROWING",
          progress:
            "Alya mulai mengenali bunyi suku kata dan berani membaca dengan suara lebih jelas.",
          difficulty: "Masih tertukar antara huruf b dan d.",
          nextSteps: "Latihan membaca lima kata pendek bersama orang tua.",
        },
      });
    } else await db.makeup.create({ data: { slotId: slot.id } });
  }
  console.log(
    "Demo data created. Owner and teacher credentials remain in the local .env file.",
  );
}
try {
  await main();
} finally {
  await db.$disconnect();
}
