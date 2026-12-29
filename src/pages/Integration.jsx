import React, { useState } from "react";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import { fmtDateTime } from "../utils/format.js";
import {
  Button,
  Details,
  ErrorBox,
  KeyValues,
  Notice,
  PageHeader,
  Panel,
  useDialogs,
} from "../components/ui.jsx";
export default function Integration() {
  const { session, notify, lastReplay, setLastReplay, can } = useApp();
  const dialogs = useDialogs();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function run() {
    if (busy || !can("integrasi", "initiate")) return;
    setBusy(true);
    try {
      if (
        !(await dialogs.confirm({
          title: "Periksa settlement",
          message: "Hitung transaksi yang masih menunggu settlement?",
          detail: CFG.notes.integrationReplay,
          danger: true,
          confirmLabel: "Periksa",
        }))
      )
        return;
      setError(null);
      const response = await API.replaySettlement({
        timeout: CFG.writeTimeoutMs,
      });
      setLastReplay({
        data: response.data,
        at: Date.now(),
        host: session.host,
      });
      notify("Pemeriksaan selesai.");
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Integrasi Settlement"
        subtitle="Periksa jumlah transaksi yang belum diproses."
      >
        <Button
          permission="integrasi"
          access="initiate"
          variant="primary"
          disabled={busy}
          onClick={run}
        >
          {busy ? "Menunggu…" : "Periksa transaksi"}
        </Button>
      </PageHeader>
      <Notice tone="warn">{CFG.notes.integrationReplay}</Notice>

      {error && <ErrorBox error={error} />}
      <Panel title="Hasil terakhir" className="settlement-result">
        <div className="panel-body">
          {lastReplay ? (
            <>
              <strong className="settlement-total">
                {lastReplay.data?.size ?? "—"}
              </strong>
              <p>Transaksi tertunda</p>
              <KeyValues
                entries={[
                  ["Waktu", fmtDateTime(lastReplay.at)],
                  ["Host", lastReplay.host],
                ]}
              />
              <Details value={lastReplay.data} />
            </>
          ) : (
            <p>Belum ada pemeriksaan dalam sesi ini.</p>
          )}
        </div>
      </Panel>
      <details className="technical">
        <summary>Detail operasi</summary>
        <div className="panel-body">
          <KeyValues
            entries={[
              ["Method", "GET"],
              ["URL", CFG.paths.integrationReplay],
              ["Cakupan", "Seluruh transaksi pending"],
              ["Autentikasi", "JWT wajib"],
              ["Proses", "Hitung transaksi tertunda"],
            ]}
          />
        </div>
      </details>
    </>
  );
}
