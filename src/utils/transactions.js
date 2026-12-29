import { toApiDateTime } from "./format.js";
export function transactionPayload(values, accountId, record) {
  const payload = {
    name: values.name.trim(),
    description: values.description?.trim() || null,
    jenis: Number(values.jenis),
    nominal: Number(values.nominal),
    transactionDate: toApiDateTime(values.transactionDate),
    idAkunKeuangan: Number(accountId),
    category: values.category_id ? { id: Number(values.category_id) } : null,
  };
  if (record) payload.id = record.id;
  else payload.externalreference = values.externalreference?.trim() || null;
  return payload;
}
