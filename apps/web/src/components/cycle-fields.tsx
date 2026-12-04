"use client";
import { useState } from "react";
import { Field } from "./form";
type Template = {
  id: string;
  name: string;
  service: "GROUP" | "PRIVATE";
  price: number;
  total: number;
};
export function CycleFields({
  templates,
  groupPercent,
  privatePercent,
  startsAt,
}: {
  templates: Template[];
  groupPercent: number;
  privatePercent: number;
  startsAt: string;
}) {
  const [name, setName] = useState("");
  const [service, setService] = useState("GROUP");
  const [total, setTotal] = useState("8");
  const [price, setPrice] = useState("");
  const [percent, setPercent] = useState(String(groupPercent));
  function changeService(value: string) {
    setService(value);
    setPercent(String(value === "PRIVATE" ? privatePercent : groupPercent));
  }
  return (
    <>
      {templates.length > 0 && (
        <Field label="Gunakan template (opsional)">
          <select
            defaultValue=""
            onChange={(e) => {
              const item = templates.find((t) => t.id === e.target.value);
              if (item) {
                setName(item.name);
                changeService(item.service);
                setTotal(String(item.total));
                setPrice(String(item.price));
              }
            }}
          >
            <option value="">Isi paket secara manual</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Nama paket">
        <input
          name="name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Calistung · 8 pertemuan"
        />
      </Field>
      <div className="form-grid">
        <Field label="Layanan">
          <select
            name="service"
            value={service}
            onChange={(e) => changeService(e.target.value)}
          >
            <option value="GROUP">Kelompok di tempat</option>
            <option value="PRIVATE">Privat di rumah</option>
          </select>
        </Field>
        <Field label="Jumlah pertemuan">
          <input
            name="total"
            type="number"
            min={1}
            max={100}
            required
            value={total}
            onChange={(e) => setTotal(e.target.value)}
          />
        </Field>
        <Field label="Harga paket (rupiah)">
          <input
            name="price"
            type="number"
            min={1}
            max={1000000000}
            required
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
        <Field
          label="Persentase guru"
          hint={`Pemilik mendapat ${100 - Number(percent)}%. Dapat disesuaikan untuk siklus ini.`}
        >
          <input
            name="teacherPercent"
            type="number"
            min={0}
            max={100}
            required
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
          />
        </Field>
        <Field label="Mulai siklus (WIB)">
          <input
            name="startsAt"
            type="datetime-local"
            defaultValue={startsAt}
            required
          />
        </Field>
      </div>
    </>
  );
}
