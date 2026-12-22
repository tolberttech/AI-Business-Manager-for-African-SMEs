import type { Field } from "./form-dialog";
interface V { name?: string; phone?: string | null; email?: string | null; address?: string | null; notes?: string | null; creditLimit?: string | null }
export const supplierFields = (_currency: string, v: V = {}): Field[] => [
  { name: "name", label: "Name", required: true, defaultValue: v.name }, { name: "phone", label: "Phone", type: "tel", half: true, defaultValue: v.phone, placeholder: "+233 24 123 4567", hint: "With country code, for WhatsApp" },
  { name: "email", label: "Email", type: "email", half: true, defaultValue: v.email }, { name: "address", label: "Address", defaultValue: v.address }, { name: "notes", label: "Notes", type: "textarea", defaultValue: v.notes },
];
export const customerFields = (currency: string, v: V = {}): Field[] => {
  const f = supplierFields(currency, v);
  f.splice(4, 0, { name: "creditLimit", label: `Credit limit (${currency})`, type: "money", defaultValue: v.creditLimit, hint: "Stops new invoices once they owe this much." });
  return f;
};
