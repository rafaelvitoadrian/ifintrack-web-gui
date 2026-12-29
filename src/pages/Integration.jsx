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
          title: "Jalankan replay settlement",
          message: "Kirim ulang SEMUA transaksi pending ke settlement engine?",
          detail: CFG.notes.integrationReplay,
          danger: true,
          confirmLabel: "Ya, jalankan",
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
      notify("Replay selesai.");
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
        subtitle="Kirim ulang transaksi yang belum diproses."
      >
        <Button
          permission="integrasi"
          access="initiate"
          variant="primary"
          disabled={busy}
          onClick={run}
        >
          {busy ? "Menunggu…" : "Jalankan replay"}
        </Button>
      </PageHeader>
      <Notice tone="warn">{CFG.notes.integrationReplay}</Notice>
      <Panel title="Detail operasi">
        <div className="panel-body">
          <KeyValues
            entries={[
              ["Method", "GET"],
              ["URL", CFG.paths.integrationReplay],
              ["Cakupan", "Seluruh transaksi pending"],
              ["Autentikasi", "JWT wajib"],
              ["Proses", "Publikasi Settlement Instruction melalui JMS"],
            ]}
          />
        </div>
      </Panel>
      {error && <ErrorBox error={error} />}
      <Panel title="Hasil terakhir">
        <div className="panel-body">
          {lastReplay ? (
            <>
              <KeyValues
                entries={[
                  ["Transaksi diproses", lastReplay.data?.size ?? "?"],
                  ["Waktu", fmtDateTime(lastReplay.at)],
                  ["Host", lastReplay.host],
                ]}
              />
              <Details value={lastReplay.data} />
            </>
          ) : (
            <p>Belum ada replay yang dijalankan dari sesi ini.</p>
          )}
        </div>
      </Panel>
    </>
  );
}
