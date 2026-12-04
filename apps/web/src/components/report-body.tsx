import { understanding } from "@/lib/format";
export function ReportBody({
  report,
}: {
  report: {
    topic: string;
    understanding: string;
    progress: string;
    difficulty: string;
    nextSteps: string;
  };
}) {
  return (
    <div className="report-body">
      <div>
        <strong>Materi / keterampilan</strong>
        {report.topic}
      </div>
      <div>
        <strong>Pemahaman</strong>
        {understanding[report.understanding]}
      </div>
      <div>
        <strong>Kemajuan</strong>
        {report.progress || "Belum ada catatan."}
      </div>
      {report.difficulty && (
        <div>
          <strong>Perlu didampingi</strong>
          {report.difficulty}
        </div>
      )}
      {report.nextSteps && (
        <div>
          <strong>Langkah berikutnya</strong>
          {report.nextSteps}
        </div>
      )}
    </div>
  );
}
