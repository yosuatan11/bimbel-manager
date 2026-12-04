"use client";
import { useState } from "react";
import { Field } from "./form";
export function SharedTopic() {
  const [topic, setTopic] = useState("");
  const [message, setMessage] = useState("");
  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <Field
        label="Materi bersama untuk kelas"
        hint="Isi sekali untuk menyalin ke laporan yang materinya masih kosong. Catatan perkembangan tetap diisi per anak."
      >
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={200}
        />
      </Field>
      <button
        type="button"
        className="button secondary"
        style={{ marginTop: 12 }}
        disabled={!topic.trim()}
        onClick={() => {
          let count = 0;
          document
            .querySelectorAll<HTMLInputElement>(
              'form[data-command="report"] input[name="topic"]',
            )
            .forEach((input) => {
              if (!input.value.trim() && !input.disabled) {
                input.value = topic.trim();
                input.dispatchEvent(new Event("input", { bubbles: true }));
                count++;
              }
            });
          setMessage(
            `Materi disalin ke ${count} laporan kosong. Simpan atau kirim setiap laporan setelah catatan anak dilengkapi.`,
          );
        }}
      >
        Terapkan materi
      </button>
      {message && (
        <p role="status" style={{ marginTop: 10 }}>
          {message}
        </p>
      )}
    </div>
  );
}
