import React, { useState } from "react";
import { Icon } from "../components/Icon.jsx";
import { API } from "../services/api.js";
import { CFG } from "../services/config.js";
import { useApp } from "../store/AppProvider.jsx";
import {
  Button,
  CopyButton,
  ErrorBox,
  Field,
  Json,
  KeyValues,
  Notice,
  PageHeader,
  Panel,
} from "../components/ui.jsx";
export default function FileUpload() {
  const { can } = useApp();
  const [file, setFile] = useState(null);
  const [participant, setParticipant] = useState("DEFAULT_PARTICIPANT");
  const [folder, setFolder] = useState("dashboard");
  const [role, setRole] = useState(CFG.uploadDefaultRole);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function upload(event) {
    event.preventDefault();
    if (busy || !can("fileupload", "initiate")) return;
    if (!file) {
      setError(new Error("Pilih file terlebih dahulu."));
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await API.uploadFile(file, {
        participant: participant.trim(),
        role,
        folder: folder.trim() || "dashboard",
      });
      let data = response.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          /* Preserve plain text responses. */
        }
      }
      setResult({ status: response.status, data });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Upload File"
        subtitle="Pilih dokumen dan tentukan folder tujuan."
      />
      <Panel title="Unggah dokumen">
        <form onSubmit={upload} className="panel-body stack">
          {!can("fileupload", "initiate") && (
            <Notice>Akun ini hanya dapat melihat formulir unggahan.</Notice>
          )}
          <fieldset
            disabled={busy || !can("fileupload", "initiate")}
            className="form-grid"
          >
            <Field
              className="upload-file"
              label="File"
              error={
                error?.message === "Pilih file terlebih dahulu."
                  ? error.message
                  : ""
              }
            >
              <input
                type="file"
                onChange={(event) => {
                  setFile(event.target.files?.[0] || null);
                  setResult(null);
                  setError(null);
                }}
              />
            </Field>
            <div className="file-state">
              <Icon name="fileupload" size={27} />
              <span>
                {file
                  ? `${file.name} · ${(file.size / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} KB`
                  : "Pilih berkas dari perangkat atau seret ke kolom file."}
              </span>
            </div>
            <Field label="Participant">
              <input
                value={participant}
                onChange={(event) => setParticipant(event.target.value)}
              />
            </Field>
            <Field label="Role">
              <select
                value={role}
                onChange={(event) => setRole(event.target.value)}
              >
                {CFG.uploadRoles.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </Field>
            <Field label="Sub-path upload">
              <input
                value={folder}
                onChange={(event) => setFolder(event.target.value)}
              />
            </Field>
          </fieldset>
          <div className="form-actions">
            <Button
              permission="fileupload"
              access="initiate"
              type="submit"
              variant="primary"
              disabled={busy}
            >
              {busy ? "Mengunggah…" : "Unggah file"}
            </Button>
          </div>
        </form>
      </Panel>
      {error && <ErrorBox error={error} />}
      {result && (
        <Panel title="Upload berhasil">
          <div className="panel-body stack">
            <KeyValues
              entries={[
                ["Status", result.status],
                ["Filename", result.data?.filename],
              ]}
            />
            {result.data?.filename && (
              <CopyButton value={result.data.filename}>
                Salin filename
              </CopyButton>
            )}
            <Json value={result.data} />
          </div>
        </Panel>
      )}
      <details className="technical">
        <summary>Detail teknis unggahan</summary>
        <div className="panel-body">
          <Notice>{CFG.notes.fileUploadAuth}</Notice>
          <KeyValues
            entries={[
              ["Method", "POST"],
              ["URL", "/fileupload/{nama}"],
              [
                "Header",
                "Authorization: Bearer <token>; roles: <role>; filter: PARTICIPANT:<nama>",
              ],
              ["Body", "multipart/form-data, field file"],
            ]}
          />
        </div>
      </details>
    </>
  );
}
